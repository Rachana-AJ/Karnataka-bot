export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      user_trips: {
        Row: {
          id: number // bigint
          created_at: string // timestamp
          trip_input: Json // jsonb
          trip_plan: string // text
          user_id: string | null // uuid
        }
        Insert: {
          created_at?: string // defaults to now()
          trip_input: Json
          trip_plan: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          trip_input?: Json
          trip_plan?: string
          user_id?: string | null
        }
        // Relationships: None
      }
      wikipedia_cache: {
        Row: {
          id: number // bigint
          title: string // text (NOT NULL)
          content: string // text (NOT NULL)
          fetched_at: string // timestamp
        }
        Insert: {
          title: string
          content: string
          fetched_at?: string // defaults to now()
        }
        Update: {
          title?: string
          content?: string
          fetched_at?: string
        }
        // Relationships: None
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

// Utility types for quick access (recommended for React components)
type PublicSchema = Database[Extract<keyof Database, "public">]

export type Tables<
  TableName extends keyof (PublicSchema["Tables"] & PublicSchema["Views"])
> = (
  PublicSchema["Tables"] &
  PublicSchema["Views"]
)[TableName] extends {
  Row: infer R
}
  ? R
  : never

export type TablesInsert<
  TableName extends keyof PublicSchema["Tables"]
> = PublicSchema["Tables"][TableName] extends {
  Insert: infer I
}
  ? I
  : never

export type TablesUpdate<
  TableName extends keyof PublicSchema["Tables"]
> = PublicSchema["Tables"][TableName] extends {
  Update: infer U
}
  ? U
  : never

export type Enums<
  EnumName extends keyof PublicSchema["Enums"]
> = PublicSchema["Enums"][EnumName]