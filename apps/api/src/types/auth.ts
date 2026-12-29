export interface AuthContext {
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
    isAnonymous: boolean;
  };
  session: {
    id: string;
    userId: string;
    expiresAt: Date;
  };
}
