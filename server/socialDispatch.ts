export type SocialPlatform = 'Facebook' | 'Instagram' | 'TikTok' | 'X';

export interface SocialDispatchRequest {
  postId: string;
  title?: string | null;
  captions: Partial<Record<SocialPlatform, string>>;
  channels: string[];
  photoFileId?: string | null;
}

export interface ChannelDispatchResult {
  channel: string;
  status: 'saved_pending';
  message: string;
}

/**
 * Centralized server-side social publishing dispatcher.
 * Real social platform API integrations (Facebook Graph API, Instagram,
 * TikTok Content Posting API, X API) can be wired in here in one place.
 */
export async function dispatchToSocialChannels(
  payload: SocialDispatchRequest,
): Promise<ChannelDispatchResult[]> {
  const { channels } = payload;

  return channels.map((channel) => ({
    channel,
    status: 'saved_pending',
    message: 'Saved. Posting to this account will be connected later.',
  }));
}
