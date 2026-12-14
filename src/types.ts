export type FeedbackStatus = 'New' | 'In progress' | 'Resolved';

export type SocialPlatform = 'Facebook' | 'Instagram' | 'TikTok' | 'X';

export type AppTab =
  | 'overview'
  | 'create'
  | 'posts'
  | 'inbox'
  | 'contacts'
  | 'messages';

export interface Contact {
  id: string;
  name: string;
  phone: string;
  grp: string;
  opted_out: boolean;
  created_at: string;
}

export interface PostRecord {
  id: string;
  title: string | null;
  caption: string;
  channels: string[];
  photo_file_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface FeedbackItem {
  id: string;
  name: string;
  ward: string | null;
  topic: string | null;
  message: string;
  status: FeedbackStatus;
  reply: string | null;
  created_at: string;
}

export interface MessageRecord {
  id: string;
  grp: string;
  channel: string;
  body: string;
  recipient_count: number;
  created_at: string;
}

export interface PlatformCaptions {
  facebook: string;
  instagram: string;
  tiktok: string;
  x: string;
}

export interface ChannelDispatchResult {
  channel: string;
  status: 'saved_pending';
  message: string;
}

export interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  text: string;
}
