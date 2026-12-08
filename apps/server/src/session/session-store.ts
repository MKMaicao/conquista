export interface GuestSession {
  playerId: string;
  nickname: string;
  avatarId: string;
  createdAt: number;
}

export interface SessionStore {
  create(token: string, session: GuestSession): Promise<void>;
  get(token: string): Promise<GuestSession | undefined>;
}

export class InMemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, GuestSession>();

  async create(token: string, session: GuestSession): Promise<void> {
    this.sessions.set(token, session);
  }

  async get(token: string): Promise<GuestSession | undefined> {
    return this.sessions.get(token);
  }
}
