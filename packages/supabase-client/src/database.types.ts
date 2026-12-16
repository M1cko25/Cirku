export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      ai_usage: {
        Row: {
          cost: number | null
          created_at: string
          tokens: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cost?: number | null
          created_at?: string
          tokens?: number | null
          user_id: string
        }
        Update: {
          cost?: number | null
          created_at?: string
          tokens?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'ai_usage_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      assets: {
        Row: {
          created_at: string
          id: string
          kind: Database['public']['Enums']['asset_kind']
          meta: NonNullable<Json>
          owner_id: string
          project_id: string | null
          size_bytes: number
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: Database['public']['Enums']['asset_kind']
          meta?: NonNullable<Json>
          owner_id?: string
          project_id?: string | null
          size_bytes?: number
          storage_path: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: Database['public']['Enums']['asset_kind']
          meta?: NonNullable<Json>
          owner_id?: string
          project_id?: string | null
          size_bytes?: number
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: 'assets_owner_id_fkey'
            columns: ['owner_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'assets_project_id_fkey'
            columns: ['project_id']
            isOneToOne: false
            referencedRelation: 'projects'
            referencedColumns: ['id']
          },
        ]
      }
      custom_parts: {
        Row: {
          content_sha256: string | null
          created_at: string
          id: string
          licence: string | null
          name: string
          owner_id: string
          part_id: string
          size_bytes: number
          source: string | null
          storage_path: string | null
          updated_at: string
          verified: boolean
          version: string | null
          visibility: Database['public']['Enums']['project_visibility']
        }
        ComputedFields: never
        Insert: {
          content_sha256?: string | null
          created_at?: string
          id?: string
          licence?: string | null
          name: string
          owner_id?: string
          part_id: string
          size_bytes?: number
          source?: string | null
          storage_path?: string | null
          updated_at?: string
          verified?: boolean
          version?: string | null
          visibility?: Database['public']['Enums']['project_visibility']
        }
        Update: {
          content_sha256?: string | null
          created_at?: string
          id?: string
          licence?: string | null
          name?: string
          owner_id?: string
          part_id?: string
          size_bytes?: number
          source?: string | null
          storage_path?: string | null
          updated_at?: string
          verified?: boolean
          version?: string | null
          visibility?: Database['public']['Enums']['project_visibility']
        }
        Relationships: [
          {
            foreignKeyName: 'custom_parts_owner_id_fkey'
            columns: ['owner_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      part_upload_events: {
        Row: {
          created_at: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          owner_id: string
        }
        Update: {
          created_at?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'part_upload_events_owner_id_fkey'
            columns: ['owner_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          plan: Database['public']['Enums']['plan_tier']
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          plan?: Database['public']['Enums']['plan_tier']
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          plan?: Database['public']['Enums']['plan_tier']
          updated_at?: string
        }
        Relationships: []
      }
      project_versions: {
        Row: {
          created_at: string
          created_by: string | null
          device_name: string | null
          document: NonNullable<Json>
          id: string
          project_id: string
          size_bytes: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          device_name?: string | null
          document: NonNullable<Json>
          id?: string
          project_id: string
          size_bytes?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          device_name?: string | null
          document?: NonNullable<Json>
          id?: string
          project_id?: string
          size_bytes?: number
        }
        Relationships: [
          {
            foreignKeyName: 'project_versions_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'project_versions_project_id_fkey'
            columns: ['project_id']
            isOneToOne: false
            referencedRelation: 'projects'
            referencedColumns: ['id']
          },
        ]
      }
      projects: {
        Row: {
          created_at: string
          current_version_id: string | null
          id: string
          local_id: string
          owner_id: string
          remixed_from_id: string | null
          size_bytes: number
          thumbnail_path: string | null
          title: string
          updated_at: string
          visibility: Database['public']['Enums']['project_visibility']
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_version_id?: string | null
          id?: string
          local_id: string
          owner_id?: string
          remixed_from_id?: string | null
          size_bytes?: number
          thumbnail_path?: string | null
          title: string
          updated_at?: string
          visibility?: Database['public']['Enums']['project_visibility']
        }
        Update: {
          created_at?: string
          current_version_id?: string | null
          id?: string
          local_id?: string
          owner_id?: string
          remixed_from_id?: string | null
          size_bytes?: number
          thumbnail_path?: string | null
          title?: string
          updated_at?: string
          visibility?: Database['public']['Enums']['project_visibility']
        }
        Relationships: [
          {
            foreignKeyName: 'projects_current_version_fk'
            columns: ['current_version_id']
            isOneToOne: false
            referencedRelation: 'project_versions'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'projects_owner_id_fkey'
            columns: ['owner_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'projects_remixed_from_id_fkey'
            columns: ['remixed_from_id']
            isOneToOne: false
            referencedRelation: 'projects'
            referencedColumns: ['id']
          },
        ]
      }
      share_links: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string | null
          project_id: string
          revoked_at: string | null
          slug: string
          version_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          expires_at?: string | null
          project_id: string
          revoked_at?: string | null
          slug: string
          version_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string | null
          project_id?: string
          revoked_at?: string | null
          slug?: string
          version_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'share_links_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'share_links_project_id_fkey'
            columns: ['project_id']
            isOneToOne: false
            referencedRelation: 'projects'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'share_links_version_id_fkey'
            columns: ['version_id']
            isOneToOne: false
            referencedRelation: 'project_versions'
            referencedColumns: ['id']
          },
        ]
      }
      storage_cleanup_queue: {
        Row: {
          attempts: number
          bucket_id: string
          claimed_at: string | null
          enqueued_at: string
          id: number
          last_error: string | null
          name: string
          owner_id: string
          reason: string
          state: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          bucket_id: string
          claimed_at?: string | null
          enqueued_at?: string
          id?: never
          last_error?: string | null
          name: string
          owner_id: string
          reason: string
          state?: string
        }
        Update: {
          attempts?: number
          bucket_id?: string
          claimed_at?: string | null
          enqueued_at?: string
          id?: never
          last_error?: string | null
          name?: string
          owner_id?: string
          reason?: string
          state?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      cirku_limits: { Args: Record<PropertyKey, never>; Returns: Json }
      cloud_asset_refs: {
        Args: { p_document: Json }
        Returns: {
          bucket_id: string
          name: string
        }[]
      }
      create_share_link: { Args: { p_project_id: string }; Returns: Json }
      enqueue_storage_cleanup: {
        Args: { p_bucket: string; p_name: string; p_reason: string }
        Returns: undefined
      }
      get_share_document: { Args: { p_slug: string }; Returns: Json }
      get_share_info: { Args: { p_slug: string }; Returns: Json }
      get_shared_part: { Args: { p_id: string }; Returns: Json }
      part_object_is_shared: { Args: { p_name: string }; Returns: boolean }
      random_slug: { Args: { p_length?: number }; Returns: string }
      save_project_version: {
        Args: {
          p_base_version_id?: string
          p_device_name: string
          p_document: Json
          p_force?: boolean
          p_local_id: string
          p_remixed_from_slug?: string
          p_title: string
        }
        Returns: Json
      }
      share_link_project: { Args: { p_slug: string }; Returns: string }
      share_owner: { Args: { p_slug: string }; Returns: string }
      storage_cleanup_claim: {
        Args: { p_limit?: number; p_owner?: string }
        Returns: {
          bucket: string
          object_name: string
          queue_id: number
        }[]
      }
      storage_cleanup_enqueue_orphans: {
        Args: { p_grace?: string; p_owner?: string }
        Returns: number
      }
      storage_cleanup_finish: { Args: { p_done: number[]; p_failed?: Json }; Returns: undefined }
      storage_has_room: { Args: Record<PropertyKey, never>; Returns: boolean }
      storage_object_is_referenced: { Args: { p_bucket: string; p_name: string }; Returns: boolean }
      storage_owner_lock: { Args: { p_owner: string }; Returns: undefined }
      storage_used: { Args: Record<PropertyKey, never>; Returns: number }
    }
    Enums: {
      asset_kind: 'model' | 'thumbnail' | 'part'
      plan_tier: 'free'
      project_visibility: 'private' | 'unlisted' | 'public'
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      asset_kind: ['model', 'thumbnail', 'part'],
      plan_tier: ['free'],
      project_visibility: ['private', 'unlisted', 'public'],
    },
  },
} as const
