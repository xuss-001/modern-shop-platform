import type AppError from "./appError";

class TokenManager {
  private accessToken: string | null = null;
  private _isRefreshing = false;
  private _isLoggedOut = false;
  private refreshSubscribers: Array<{
    resolve: (token: string) => void;
    reject: (error: AppError) => void;
  }> = [];

  getAccessToken(): string | null {
    return this.accessToken;
  }

  setAccessToken(token: string): void {
    this.accessToken = token;
  }

  clearAccessToken(): void {
    this.accessToken = null;
  }

  setRefreshing(status: boolean): void {
    this._isRefreshing = status;
  }

  isRefreshing(): boolean {
    return this._isRefreshing;
  }

  addRefreshSubscriber(subscriber: {
    resolve: (token: string) => void;
    reject: (error: AppError) => void;
  }): void {
    this.refreshSubscribers.push(subscriber);
  }

  clearRefreshSubscribers(): void {
    this.refreshSubscribers = [];
  }

  notifyRefreshSubscribers(token: string): void {
    this.refreshSubscribers.forEach((sub) => sub.resolve(token));
  }

  rejectRefreshSubscribers(error: AppError): void {
    this.refreshSubscribers.forEach((sub) => sub.reject(error));
  }

  setLogOut(status: boolean): void {
    this._isLoggedOut = status;
  }

  getLogOut(): boolean {
    return this._isLoggedOut;
  }

  isLoggedOut(): boolean {
    return this._isLoggedOut;
  }
}

const tokenManager = new TokenManager();
export default tokenManager;
