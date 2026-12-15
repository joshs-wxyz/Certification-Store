export interface AuthUser {
  id: number;
  name: string;
  email: string;
  username?: string;
  isSuperAdmin?: boolean;
}

export interface RegisterCredentials {
  name: string;
  email: string;
  password: string;
}

export interface LoginCredentials {
  email: string;
  password: string;
}
