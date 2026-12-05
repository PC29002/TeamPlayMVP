import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class SupabaseService {
  private readonly supabase: SupabaseClient;

  constructor() {
    const url = (environment.supabaseUrl || '')
      .trim()
      .replace(/\/rest\/v1\/?$/, '')
      .replace(/\/+$/, '');

    if (!url) {
      throw new Error('[SupabaseService] environment.supabaseUrl is not defined.');
    }
    if (!environment.supabaseKey) {
      throw new Error('[SupabaseService] environment.supabaseKey is not defined.');
    }

    this.supabase = createClient(
      url,
      environment.supabaseKey
    );
  }

  get client(): SupabaseClient {
    return this.supabase;
  }
}
