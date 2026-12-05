import { Injectable } from '@angular/core';
import { SupabaseService } from '../services/supabase.service';

export interface UserData {
  id?: number;
  Name: string;
  loggedIn: number;
}

@Injectable({
  providedIn: 'root'
})
export class PlayerRepository {

  constructor(
    private supabaseService: SupabaseService
  ) {}

  async getUsers() {
    const { data, error } = await this.supabaseService.client
      .from('UserData')
      .select('*');

    if (error) {
      console.error(error);
      throw error;
    }

    return data;
  }

  async addUser(user: UserData) {
    const { data, error } = await this.supabaseService.client
      .from('UserData')
      .insert([user])
      .select();

    if (error) {
      console.error('[PlayerRepository] Error adding user:', error);
      throw error;
    }

    return data;
  }

  /**
   * Fetches a user record by name case-insensitively.
   */
  async getUserByName(name: string): Promise<UserData | null> {
    const { data, error } = await this.supabaseService.client
      .from('UserData')
      .select('*')
      .ilike('Name', name);

    if (error) {
      console.error('[PlayerRepository] Error fetching user by name:', error);
      throw error;
    }

    if (!data || data.length === 0) {
      return null;
    }

    // If multiple rows exist, prioritize any active session record
    const active = data.find((u: UserData) => u.loggedIn === 1);
    return (active || data[0]) as UserData;
  }

  /**
   * Atomically acquires the login lock for an existing user.
   * Succeeds only if loggedIn is currently 0.
   */
  async acquireUserLogin(id: number): Promise<boolean> {
    const startTime = performance.now();
    const diagnosticPayload = {
      operation: 'UPDATE',
      targetTable: 'UserData',
      recordId: id,
      expectedCurrentLoggedIn: 0,
      intendedNewLoggedIn: 1,
      requestStarted: true
    };
    console.log('[PlayerRepository] acquireUserLogin - START:', diagnosticPayload);

    try {
      const { data, error, count, status, statusText } = await this.supabaseService.client
        .from('UserData')
        .update({ loggedIn: 1 }, { count: 'exact' })
        .eq('id', id)
        .eq('loggedIn', 0);

      const durationMs = Math.round(performance.now() - startTime);
      console.log('[PlayerRepository] acquireUserLogin - COMPLETE:', {
        ...diagnosticPayload,
        requestCompleted: true,
        httpStatus: status,
        statusText,
        returnedCount: count,
        returnedData: data,
        returnedError: error,
        durationMs
      });

    if (error) {
        console.error('[PlayerRepository] acquireUserLogin error:', error);
      throw error;
    }

      if (typeof count === 'number' && count !== null) {
        return count === 1;
      }
      return status === 200 || status === 204;
    } catch (err: any) {
      const durationMs = Math.round(performance.now() - startTime);
      console.error('[PlayerRepository] acquireUserLogin - EXCEPTION:', {
        ...diagnosticPayload,
        requestCompleted: false,
        errorName: err?.name,
        errorMessage: err?.message,
        errorCode: err?.code,
        durationMs
      });
      throw err;
    }
  }

  /**
   * Registers a new user record with active status (loggedIn = 1).
   */
  async createUser(name: string): Promise<UserData> {
    const data = await this.addUser({ Name: name, loggedIn: 1 });
    if (!data || data.length === 0) {
      throw new Error('Failed to insert user record.');
    }

    return data[0] as UserData;
  }

  /**
   * Atomically releases the login lock for the user with the given ID.
   */
  async releaseUserLogin(id: number): Promise<boolean> {
    const startTime = performance.now();
    console.log('[PlayerRepository] releaseUserLogin - START:', {
      operation: 'UPDATE',
      targetTable: 'UserData',
      recordId: id,
      expectedCurrentLoggedIn: 1,
      intendedNewLoggedIn: 0,
      requestStarted: true
    });

    try {
      const { data, error, count, status } = await this.supabaseService.client
        .from('UserData')
        .update({ loggedIn: 0 }, { count: 'exact' })
        .eq('id', id);

      const durationMs = Math.round(performance.now() - startTime);
      console.log('[PlayerRepository] releaseUserLogin - COMPLETE:', {
        operation: 'UPDATE',
        targetTable: 'UserData',
        recordId: id,
        requestCompleted: true,
        httpStatus: status,
        returnedCount: count,
        returnedData: data,
        returnedError: error,
        durationMs
      });

    if (error) {
      console.error('[PlayerRepository] Error releasing user login lock:', error);
      throw error;
    }

      if (typeof count === 'number') {
        return count === 1;
      }
      return status === 200 || status === 204;
    } catch (err) {
      console.error('[PlayerRepository] releaseUserLogin exception:', err);
      throw err;
    }
  }

  /**
   * Atomically releases the login lock for the user with the given name.
   */
  async releaseUserLoginByName(name: string): Promise<boolean> {
    const startTime = performance.now();
    console.log('[PlayerRepository] releaseUserLoginByName - START:', {
      operation: 'UPDATE',
      targetTable: 'UserData',
      name,
      intendedNewLoggedIn: 0,
      requestStarted: true
    });

    try {
      const { data, error, count, status } = await this.supabaseService.client
        .from('UserData')
        .update({ loggedIn: 0 }, { count: 'exact' })
        .ilike('Name', name);

      const durationMs = Math.round(performance.now() - startTime);
      console.log('[PlayerRepository] releaseUserLoginByName - COMPLETE:', {
        operation: 'UPDATE',
        targetTable: 'UserData',
        name,
        requestCompleted: true,
        httpStatus: status,
        returnedCount: count,
        returnedData: data,
        returnedError: error,
        durationMs
      });

    if (error) {
      console.error('[PlayerRepository] Error releasing user login lock by name:', error);
      throw error;
    }

      if (typeof count === 'number') {
        return count >= 1;
      }
      return status === 200 || status === 204;
    } catch (err) {
      console.error('[PlayerRepository] releaseUserLoginByName exception:', err);
      throw err;
    }
  }
}
