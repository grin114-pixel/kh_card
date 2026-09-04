import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export type TableRow = {
  id: string
  date: string
  content: string
  amount: number
  checked: boolean
  sort_order: number
}

export type KhCard = {
  id: string
  name: string
  rows: TableRow[]
  manual_total: number | null
  created_at: string
}

export type Database = {
  public: {
    Tables: {
      kh_card_cards: {
        Row: {
          id: string
          name: string
          rows: TableRow[]
          manual_total: number | null
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          rows?: TableRow[]
          manual_total?: number | null
          created_at?: string
        }
        Update: {
          id?: string
          name?: string
          rows?: TableRow[]
          manual_total?: number | null
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

let supabaseClient: SupabaseClient<Database> | null = null

function getSupabaseUrl() {
  return String(import.meta.env.VITE_SUPABASE_URL ?? '').trim()
}

function getSupabaseAnonKey() {
  return String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()
}

export function isSupabaseConfigured() {
  return Boolean(getSupabaseUrl() && getSupabaseAnonKey())
}

export function getSupabaseClient() {
  if (supabaseClient) return supabaseClient

  const url = getSupabaseUrl()
  const key = getSupabaseAnonKey()

  if (!url || !key) {
    throw new Error('Supabase 환경 변수가 설정되지 않았어요.')
  }

  supabaseClient = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  return supabaseClient
}
