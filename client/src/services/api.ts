import type {
  ChatMessage,
  CinemaThemeId,
  CreateRoomResponse,
  IceServerConfig,
  JoinRoomResponse,
  MediaState,
  RoomSnapshot,
  RoomValidationResponse,
} from '@shared/index';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function resolveMediaUrl(pathOrUrl: string | null | undefined): string {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${API_BASE}${pathOrUrl}`;
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data as T;
}

export const api = {
  async health() {
    return requestJson<{ status: string; turnConfigured: boolean; maxUploadMb: number }>(
      '/api/health'
    );
  },

  async fetchIceServers(): Promise<IceServerConfig> {
    return requestJson<IceServerConfig>('/api/ice-servers');
  },

  async createRoom(payload: {
    displayName: string;
    avatarId: string;
    accentColor: string;
    title: string;
    theme: CinemaThemeId;
  }): Promise<CreateRoomResponse> {
    return requestJson<CreateRoomResponse>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async validateRoom(code: string, sessionToken?: string | null): Promise<RoomValidationResponse> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return requestJson<RoomValidationResponse>(`/api/rooms/${encodeURIComponent(normalized)}/validate`, {
      headers: sessionToken ? { 'x-session-token': sessionToken } : {},
    });
  },

  async joinRoom(
    code: string,
    payload: {
      displayName: string;
      avatarId: string;
      accentColor: string;
      sessionToken?: string | null;
    }
  ): Promise<JoinRoomResponse & { rejoined?: boolean }> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return requestJson<JoinRoomResponse & { rejoined?: boolean }>(
      `/api/rooms/${encodeURIComponent(normalized)}/join`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  async fetchRoom(
    code: string,
    sessionToken: string
  ): Promise<{ room: RoomSnapshot; messages: ChatMessage[]; participantId: string }> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return requestJson(`/api/rooms/${encodeURIComponent(normalized)}`, {
      headers: { 'x-session-token': sessionToken },
    });
  },

  uploadVideoWithProgress(
    code: string,
    sessionToken: string,
    file: File,
    onProgress: (percent: number) => void
  ): Promise<{ room: RoomSnapshot; media: MediaState }> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/api/rooms/${encodeURIComponent(normalized)}/upload`);
      xhr.setRequestHeader('x-session-token', sessionToken);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };

      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(data);
          } else {
            reject(new Error(data.error || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error('Invalid server response during upload.'));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading video.'));
      xhr.onabort = () => reject(new Error('Upload canceled.'));

      const formData = new FormData();
      formData.append('video', file);
      xhr.send(formData);
    });
  },

  async uploadSubtitle(
    code: string,
    sessionToken: string,
    file: File
  ): Promise<{ room: RoomSnapshot; subtitleUrl: string }> {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const formData = new FormData();
    formData.append('subtitle', file);
    const res = await fetch(`${API_BASE}/api/rooms/${encodeURIComponent(normalized)}/subtitle`, {
      method: 'POST',
      headers: { 'x-session-token': sessionToken },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Subtitle upload failed.');
    }
    return data;
  },
};
