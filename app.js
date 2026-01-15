// 🔴 请替换为你的 Supabase 配置
const SUPABASE_URL = 'https://umlqmncynvngyyoshdqv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_9bV0IYgNSiKddI3wpgDfNg_ueMqWOol';

const { createClient } = supabase;
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const { createApp, ref, computed, onMounted } = Vue;

createApp({
    setup() {
        // --- 状态变量 ---
        const currentView = ref('home');
        const showMobileMenu = ref(false);
        const user = ref(null);
        const profile = ref(null);
        
        // 数据
        const books = ref([]);
        const bookFilter = ref('all');
        const wikiSentences = ref([
            "太阳之为病，脉浮，头项强痛而恶寒。",
            "太阳病，发热，汗出，恶风，脉缓者，名为中风。",
            "太阳病，或已发热，或未发热，必恶寒，体痛，呕逆，脉阴阳俱紧者，名为伤寒。"
        ]);
        const annotations = ref([]);
        const currentSentenceIdx = ref(null);
        const showSidebar = ref(false);
        const newAnnotation = ref('');
        const posts = ref([]);
        const forumTabs = ['中医药', '偏方', '典籍讨论', '名医推荐'];
        const currentForumTab = ref('中医药');
        
        // AI & Admin
        const aiMessages = ref([{role:'ai', content:'阁下有何医理不明之处？(演示模式)'}]);
        const aiInput = ref('');
        const adminData = ref({ userCount: 0, eventsToday: 0, logs: [] });

        // 交互状态
        const showAuthModal = ref(false);
        const isRegister = ref(false);
        const authForm = ref({ email: '', password: '', username: '' });
        const showPostModal = ref(false);
        const newPost = ref({ title: '', content: '', category: '中医药' });
        const uploadStatus = ref('');

        // --- 初始化 ---
        onMounted(async () => {
            const { data } = await sb.auth.getSession();
            if (data.session) {
                user.value = data.session.user;
                fetchProfile(user.value.id);
            }
            loadBooks();
            loadPosts();
            loadAnnotations();
            track('visit_site', 'homepage');
        });

        // --- 核心逻辑 ---

        // 1. 导航与埋点
        function navTo(view) {
            currentView.value = view;
            showMobileMenu.value = false;
            track('nav_click', view);
            if (view === 'admin') loadAdminData();
        }

        // 2. 埋点系统 (Data Burial)
        async function track(eventName, eventData) {
            console.log(`[埋点] ${eventName}: ${eventData}`);
            // 发送给 Supabase
            await sb.from('analytics').insert({
                event_name: eventName,
                event_data: eventData,
                user_id: user.value?.id || null
            });
        }

        // 3. 用户认证
        async function handleAuth() {
            try {
                if (isRegister.value) {
                    const { error } = await sb.auth.signUp({
                        email: authForm.value.email,
                        password: authForm.value.password,
                        options: { data: { username: authForm.value.username } }
                    });
                    if (error) throw error;
                    alert('注册成功！请登录');
                    isRegister.value = false;
                } else {
                    const { data, error } = await sb.auth.signInWithPassword({
                        email: authForm.value.email,
                        password: authForm.value.password
                    });
                    if (error) throw error;
                    user.value = data.user;
                    fetchProfile(user.value.id);
                    showAuthModal.value = false;
                    track('login', 'success');
                }
            } catch (e) {
                alert(e.message);
            }
        }

        async function fetchProfile(uid) {
            const { data } = await sb.from('profiles').select('*').eq('id', uid).single();
            profile.value = data;
        }

        function logout() {
            sb.auth.signOut();
            user.value = null;
            profile.value = null;
            location.reload();
        }

        // 4. 书籍上传
        async function handleUpload(e) {
            if (!user.value) return alert('请先登录');
            const file = e.target.files[0];
            if (!file) return;

            uploadStatus.value = '上传中...';
            const fileName = `${Date.now()}_${file.name}`;
            
            // 上传文件
            const { error: upErr } = await sb.storage.from('books').upload(fileName, file);
            if (upErr) {
                uploadStatus.value = '失败: ' + upErr.message;
                return;
            }

            // 获取URL
            const { data: { publicUrl } } = sb.storage.from('books').getPublicUrl(fileName);

            // 存入数据库
            await sb.from('books').insert({
                title: file.name,
                category: bookFilter.value === 'all' ? '典籍' : bookFilter.value,
                file_url: publicUrl,
                uploader_id: user.value.id,
                uploader_name: profile.value.username
            });

            // 奖励积分
            updatePoints(20);
            uploadStatus.value = '';
            loadBooks();
            track('upload_book', file.name);
        }

        async function loadBooks() {
            const { data } = await sb.from('books').select('*').order('created_at', { ascending: false });
            books.value = data || [];
        }

        // 5. Wiki 批注
        function openAnnotation(idx) {
            currentSentenceIdx.value = idx;
            showSidebar.value = true;
            track('view_annotation', `idx_${idx}`);
        }

        function hasAnnotation(idx) {
            return annotations.value.some(a => a.sentence_index === idx);
        }

        async function submitAnnotation() {
            if (!newAnnotation.value) return;
            await sb.from('annotations').insert({
                book_title: '伤寒论',
                sentence_index: currentSentenceIdx.value,
                content: newAnnotation.value,
                user_id: user.value.id,
                user_name: profile.value.username
            });
            newAnnotation.value = '';
            updatePoints(5); // 批注奖励
            loadAnnotations();
            track('add_annotation', `idx_${currentSentenceIdx.value}`);
        }

        async function loadAnnotations() {
            const { data } = await sb.from('annotations').select('*');
            annotations.value = data || [];
        }

        const currentAnnotations = computed(() => {
            return annotations.value.filter(a => a.sentence_index === currentSentenceIdx.value);
        });

        // 6. 论坛与积分
        async function createPost() {
            if (!newPost.value.title) return;
            await sb.from('posts').insert({
                title: newPost.value.title,
                content: newPost.value.content,
                category: newPost.value.category,
                author_id: user.value.id,
                author_name: profile.value.username
            });
            showPostModal.value = false;
            updatePoints(10); // 发帖奖励
            loadPosts();
            track('create_post', newPost.value.category);
        }

        async function loadPosts() {
            const { data } = await sb.from('posts').select('*').order('created_at', { ascending: false });
            posts.value = data || [];
        }

        async function likePost(post) {
            if (!user.value) return alert('请先登录');
            const newLikes = (post.likes || 0) + 1;
            // 乐观更新
            post.likes = newLikes; 
            await sb.from('posts').update({ likes: newLikes }).eq('id', post.id);
            track('like_post', post.id);
        }

        const filteredPosts = computed(() => {
            return posts.value.filter(p => p.category === currentForumTab.value);
        });

        async function updatePoints(amount) {
            const newPoints = (profile.value.points || 0) + amount;
            await sb.from('profiles').update({ points: newPoints }).eq('id', user.value.id);
            profile.value.points = newPoints;
            alert(`操作成功！积分 +${amount}`);
        }

        // 7. AI 模拟 (RAG Mock)
        function sendAiMessage() {
            if (!aiInput.value) return;
            const q = aiInput.value;
            aiMessages.value.push({ role: 'user', content: q });
            aiInput.value = '';
            
            // 模拟AI思考与回答 (前端模拟，真实环境需调用Edge Function)
            setTimeout(() => {
                let answer = "此处为前端演示。在真实部署中，我们会将书籍内容切片向量化，通过Supabase Vector Search检索相关段落，再发送给大模型生成回答。";
                if(q.includes("伤寒")) answer = "《伤寒论》中提到，太阳病脉浮，头项强痛而恶寒。这是外感风寒表实证的典型表现。";
                if(q.includes("偏方")) answer = "偏方需谨慎使用。关于您提到的症状，建议参考本站《本草纲目》板块的讨论。";
                
                aiMessages.value.push({ role: 'ai', content: answer });
                track('ask_ai', q);
            }, 800);
        }

        // 8. Admin 数据分析
        async function loadAdminData() {
            if (profile.value?.role !== 'admin') return;
            
            // 获取简单的统计
            const { count: userCount } = await sb.from('profiles').select('*', { count: 'exact', head: true });
            
            // 获取今日埋点日志
            const { data: logs } = await sb.from('analytics').select('*').order('created_at', { ascending: false }).limit(50);
            
            adminData.value = {
                userCount: userCount || 0,
                eventsToday: logs?.length || 0,
                logs: logs || []
            };
        }

        const isAdmin = computed(() => profile.value?.role === 'admin');

        return {
            currentView, navTo, showMobileMenu,
            user, profile, isAdmin, logout,
            // Auth
            showAuthModal, isRegister, authForm, handleAuth,
            // Books
            books, bookFilter, handleUpload, uploadStatus,
            // Wiki
            wikiSentences, currentAnnotations, showSidebar, openAnnotation, hasAnnotation, newAnnotation, submitAnnotation,
            // Forum
            forumTabs, currentForumTab, filteredPosts, showPostModal, newPost, createPost, likePost,
            // AI
            aiMessages, aiInput, sendAiMessage,
            // Admin
            adminData
        };
    }
}).mount('#app');