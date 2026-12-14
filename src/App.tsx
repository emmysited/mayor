import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type {
  AppTab,
  Contact,
  FeedbackItem,
  MessageRecord,
  PostRecord,
  ToastMessage,
} from './types';
import { getSupabase } from './lib/supabase';
import { Toast } from './components/Toast';
import { SignInView } from './components/SignInView';
import { Shell } from './components/Shell';
import { OverviewPage } from './pages/OverviewPage';
import { NewPostPage } from './pages/NewPostPage';
import { PostsPage } from './pages/PostsPage';
import { InboxPage } from './pages/InboxPage';
import { ContactsPage } from './pages/ContactsPage';
import { MessagesPage } from './pages/MessagesPage';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('overview');

  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [feedback, setFeedback] = useState<FeedbackItem[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (type: ToastMessage['type'], text: string) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: Date.now(), type, text });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 3600);
    },
    [],
  );

  const fetchPosts = useCallback(async () => {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    setPosts((data || []) as PostRecord[]);
  }, []);

  const fetchFeedback = useCallback(async () => {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from('feedback')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    setFeedback((data || []) as FeedbackItem[]);
  }, []);

  const fetchContacts = useCallback(async () => {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from('contacts')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    setContacts((data || []) as Contact[]);
  }, []);

  const fetchMessages = useCallback(async () => {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    setMessages((data || []) as MessageRecord[]);
  }, []);

  const loadAllData = useCallback(async () => {
    setDataLoading(true);
    try {
      await Promise.all([
        fetchPosts(),
        fetchFeedback(),
        fetchContacts(),
        fetchMessages(),
      ]);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Could not load office data. Please refresh.',
      );
    } finally {
      setDataLoading(false);
    }
  }, [fetchPosts, fetchFeedback, fetchContacts, fetchMessages, showToast]);

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;

    (async () => {
      try {
        const supabase = await getSupabase();
        const { data } = await supabase.auth.getSession();
        if (!mounted) return;
        setSession(data.session ?? null);
        setAuthReady(true);

        const { data: listener } = supabase.auth.onAuthStateChange(
          (_event, nextSession) => {
            if (!mounted) return;
            setSession(nextSession ?? null);
          },
        );
        unsubscribe = () => listener.subscription.unsubscribe();
      } catch (err) {
        if (!mounted) return;
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Could not connect to CivicConnect.',
        );
        setAuthReady(true);
      }
    })();

    return () => {
      mounted = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session) {
      void loadAllData();
    } else {
      setPosts([]);
      setFeedback([]);
      setContacts([]);
      setMessages([]);
      setSelectedContactIds([]);
    }
  }, [session, loadAllData]);

  async function handleSignOut() {
    try {
      const supabase = await getSupabase();
      await supabase.auth.signOut();
      setActiveTab('overview');
      showToast('info', 'Signed out.');
    } catch {
      showToast('error', 'Could not sign out. Please try again.');
    }
  }

  function handleSelectTab(tab: AppTab) {
    setActiveTab(tab);
    window.scrollTo(0, 0);
  }

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] grid place-items-center bg-[#0b3d2e] text-white p-6">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 rounded-full border-2 border-[#c9992f] bg-[#f6ecd2] text-[#0b3d2e] grid place-items-center font-display text-2xl font-bold mx-auto">
            M
          </div>
          <p className="text-sm text-white/80">Loading CivicConnect...</p>
        </div>
      </div>
    );
  }

  if (authError) {
    return (
      <div className="min-h-[100dvh] grid place-items-center bg-[#f4f6f5] p-6">
        <div className="max-w-md w-full bg-white border border-[#e2e8e4] rounded-2xl p-6 text-center shadow-sm">
          <h1 className="font-display text-xl font-bold text-[#14201b]">
            Connection problem
          </h1>
          <p className="text-sm text-[#5f6d66] mt-2">{authError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0b3d2e] text-white font-semibold text-sm cursor-pointer"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <SignInView
          onSignedIn={() => showToast('success', 'Welcome back.')}
          onError={(msg) => showToast('error', msg)}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  const openInboxCount = feedback.filter((item) => item.status !== 'Resolved').length;

  return (
    <>
      <Shell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        openInboxCount={openInboxCount}
        staffEmail={session.user.email || ''}
        onSignOut={() => void handleSignOut()}
      >
        {activeTab === 'overview' && (
          <OverviewPage
            posts={posts}
            feedback={feedback}
            contacts={contacts}
            loading={dataLoading}
            onNavigate={handleSelectTab}
          />
        )}

        {activeTab === 'create' && (
          <NewPostPage
            onPostSaved={(newPost) => {
              setPosts((prev) => [newPost, ...prev]);
            }}
            onNavigate={handleSelectTab}
            onToast={showToast}
          />
        )}

        {activeTab === 'posts' && (
          <PostsPage
            posts={posts}
            loading={dataLoading}
            onNavigate={handleSelectTab}
          />
        )}

        {activeTab === 'inbox' && (
          <InboxPage
            feedback={feedback}
            loading={dataLoading}
            onFeedbackUpdated={fetchFeedback}
            onToast={showToast}
          />
        )}

        {activeTab === 'contacts' && (
          <ContactsPage
            contacts={contacts}
            loading={dataLoading}
            selectedIds={selectedContactIds}
            onChangeSelectedIds={setSelectedContactIds}
            onMessageSelected={() => handleSelectTab('messages')}
            onContactsUpdated={fetchContacts}
            onToast={showToast}
          />
        )}

        {activeTab === 'messages' && (
          <MessagesPage
            contacts={contacts}
            messages={messages}
            selectedContactIds={selectedContactIds}
            loading={dataLoading}
            onMessagesUpdated={fetchMessages}
            onClearSelectedContacts={() => setSelectedContactIds([])}
            onToast={showToast}
          />
        )}
      </Shell>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
