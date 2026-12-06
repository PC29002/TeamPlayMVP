import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../services/supabase.service';

export interface UserData {
  id: number;
  Name: string;
  loggedIn: number;
  auth_user_id: string;
}

@Injectable({ providedIn: 'root' })
export class PlayerRepository {
  private readonly supabaseService = inject(SupabaseService);

  async getUserByAuthId(authUserId: string): Promise<UserData | null> {
    const { data, error } = await this.supabaseService.client
      .from('UserData')
      .select('id, Name, loggedIn, auth_user_id')
      .eq('auth_user_id', authUserId)
      .maybeSingle();

    if (error) throw error;
    return data as UserData | null;
  }

  async createPlayer(name: string): Promise<UserData> {
    const { data, error } = await this.supabaseService.client.rpc('create_player', {
      p_name: name,
    });

    if (error) throw error;

    const player = Array.isArray(data) ? data[0] : data;
    if (!player?.id || !player?.auth_user_id) {
      throw new Error('Player record was not returned after creation.');
    }
    return player as UserData;
  }

  async setLoggedIn(loggedIn: boolean): Promise<boolean> {
    const { data, error } = await this.supabaseService.client.rpc('set_player_logged_in', {
      p_logged_in: loggedIn ? 1 : 0,
    });

    if (error) throw error;
    return data === true;
  }

  async touchSession(): Promise<boolean> {
    const { data, error } = await this.supabaseService.client.rpc('touch_player_session');

    if (error) throw error;
    return Boolean(data);
  }
}
