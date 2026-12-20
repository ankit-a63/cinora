-- ─────────────────────────────────────────────────────────────────
-- CINORA — Free Supabase PostgreSQL Schema + RLS + Realtime Setup
-- Designed & Developed by Ankit Singh
--
-- HOW TO USE:
-- 1. Create a free project at https://supabase.com
-- 2. Open SQL Editor -> New Query -> Paste this entire file -> Run
-- 3. Copy your Project URL and Publishable/Anon Key from:
--    Settings -> API
-- 4. Add these two Environment Variables in Vercel (cinoraa.vercel.app)
--    and/or client/.env:
--      VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
--      VITE_SUPABASE_ANON_KEY=YOUR_ANON_OR_PUBLISHABLE_KEY
-- ─────────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─── 1. TABLES ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.cinora_rooms (
  code TEXT PRIMARY KEY CHECK (char_length(code) BETWEEN 4 AND 12),
  title TEXT NOT NULL DEFAULT 'Private Screening',
  theme TEXT NOT NULL DEFAULT 'classic',
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'countdown', 'playing', 'closed')),
  source_type TEXT NOT NULL DEFAULT 'none' CHECK (source_type IN ('none', 'upload', 'youtube')),
  media_url TEXT,
  media_name TEXT,
  media_mime TEXT,
  media_size BIGINT,
  subtitle_url TEXT,
  youtube_id TEXT,
  is_playing BOOLEAN NOT NULL DEFAULT FALSE,
  playback_time DOUBLE PRECISION NOT NULL DEFAULT 0,
  playback_rate DOUBLE PRECISION NOT NULL DEFAULT 1,
  last_state_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
  seq INTEGER NOT NULL DEFAULT 0,
  movie_started_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '12 hours'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cinora_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL REFERENCES public.cinora_rooms(code) ON DELETE CASCADE,
  session_token TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar_id TEXT NOT NULL DEFAULT 'violet',
  accent_color TEXT NOT NULL DEFAULT '#8b5cf6',
  is_host BOOLEAN NOT NULL DEFAULT FALSE,
  is_ready BOOLEAN NOT NULL DEFAULT FALSE,
  is_online BOOLEAN NOT NULL DEFAULT TRUE,
  camera_on BOOLEAN NOT NULL DEFAULT FALSE,
  mic_on BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cinora_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL REFERENCES public.cinora_rooms(code) ON DELETE CASCADE,
  participant_id UUID REFERENCES public.cinora_participants(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  avatar_id TEXT NOT NULL DEFAULT 'violet',
  content TEXT NOT NULL CHECK (char_length(content) <= 600),
  kind TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'system', 'reaction')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── 2. INDEXES ──────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_cinora_rooms_expires
  ON public.cinora_rooms(expires_at);

CREATE INDEX IF NOT EXISTS idx_cinora_participants_room
  ON public.cinora_participants(room_code, joined_at);

CREATE INDEX IF NOT EXISTS idx_cinora_messages_room_time
  ON public.cinora_messages(room_code, created_at);

-- ─── 3. EXPOSE TABLES TO DATA API & ENABLE RLS ───────────────────

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cinora_rooms TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cinora_participants TO anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.cinora_messages TO anon, authenticated;

ALTER TABLE public.cinora_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cinora_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cinora_messages ENABLE ROW LEVEL SECURITY;

-- Guest-based rooms (no paid auth required): allow active room operations
DROP POLICY IF EXISTS "cinora_rooms_select" ON public.cinora_rooms;
CREATE POLICY "cinora_rooms_select" ON public.cinora_rooms
  FOR SELECT TO anon, authenticated
  USING (status <> 'closed' AND expires_at > NOW());

DROP POLICY IF EXISTS "cinora_rooms_insert" ON public.cinora_rooms;
CREATE POLICY "cinora_rooms_insert" ON public.cinora_rooms
  FOR INSERT TO anon, authenticated
  WITH CHECK (char_length(code) BETWEEN 4 AND 12);

DROP POLICY IF EXISTS "cinora_rooms_update" ON public.cinora_rooms;
CREATE POLICY "cinora_rooms_update" ON public.cinora_rooms
  FOR UPDATE TO anon, authenticated
  USING (status <> 'closed' AND expires_at > NOW())
  WITH CHECK (char_length(code) BETWEEN 4 AND 12);

DROP POLICY IF EXISTS "cinora_participants_select" ON public.cinora_participants;
CREATE POLICY "cinora_participants_select" ON public.cinora_participants
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.cinora_rooms r
    WHERE r.code = room_code AND r.status <> 'closed' AND r.expires_at > NOW()
  ));

DROP POLICY IF EXISTS "cinora_participants_insert" ON public.cinora_participants;
CREATE POLICY "cinora_participants_insert" ON public.cinora_participants
  FOR INSERT TO anon, authenticated
  WITH CHECK (char_length(display_name) BETWEEN 1 AND 32);

DROP POLICY IF EXISTS "cinora_participants_update" ON public.cinora_participants;
CREATE POLICY "cinora_participants_update" ON public.cinora_participants
  FOR UPDATE TO anon, authenticated
  USING (TRUE)
  WITH CHECK (char_length(display_name) BETWEEN 1 AND 32);

DROP POLICY IF EXISTS "cinora_participants_delete" ON public.cinora_participants;
CREATE POLICY "cinora_participants_delete" ON public.cinora_participants
  FOR DELETE TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "cinora_messages_select" ON public.cinora_messages;
CREATE POLICY "cinora_messages_select" ON public.cinora_messages
  FOR SELECT TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.cinora_rooms r
    WHERE r.code = room_code AND r.status <> 'closed' AND r.expires_at > NOW()
  ));

DROP POLICY IF EXISTS "cinora_messages_insert" ON public.cinora_messages;
CREATE POLICY "cinora_messages_insert" ON public.cinora_messages
  FOR INSERT TO anon, authenticated
  WITH CHECK (char_length(content) BETWEEN 1 AND 600);

-- ─── 4. ATOMIC 2-SEAT JOIN FUNCTION (PREVENTS 3RD PARTICIPANT) ───

CREATE OR REPLACE FUNCTION public.cinora_join_room(
  p_code TEXT,
  p_display_name TEXT,
  p_avatar_id TEXT DEFAULT 'azure',
  p_accent_color TEXT DEFAULT '#38bdf8',
  p_session_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_code TEXT := upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  v_room public.cinora_rooms%ROWTYPE;
  v_existing public.cinora_participants%ROWTYPE;
  v_count INTEGER;
  v_new_token TEXT;
  v_new_id UUID;
BEGIN
  -- Lock the room row so two simultaneous joins cannot exceed 2 seats
  SELECT * INTO v_room
  FROM public.cinora_rooms
  WHERE code = v_code
  FOR UPDATE;

  IF NOT FOUND OR v_room.status = 'closed' OR v_room.expires_at <= NOW() THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_NOT_FOUND', 'error', 'Room not found or has expired.');
  END IF;

  -- Check if returning with an existing session token
  IF p_session_token IS NOT NULL AND char_length(p_session_token) >= 8 THEN
    SELECT * INTO v_existing
    FROM public.cinora_participants
    WHERE room_code = v_code AND session_token = p_session_token;

    IF FOUND THEN
      UPDATE public.cinora_participants
      SET display_name = left(trim(p_display_name), 32),
          avatar_id = p_avatar_id,
          accent_color = p_accent_color,
          is_online = TRUE,
          last_seen_at = NOW()
      WHERE id = v_existing.id
      RETURNING * INTO v_existing;

      RETURN jsonb_build_object('ok', TRUE, 'rejoined', TRUE, 'participant_id', v_existing.id, 'session_token', v_existing.session_token);
    END IF;
  END IF;

  -- Enforce strict 2-participant cap
  SELECT COUNT(*) INTO v_count
  FROM public.cinora_participants
  WHERE room_code = v_code;

  IF v_count >= 2 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_FULL', 'error', 'This private cinema room is already full (maximum 2 participants).');
  END IF;

  v_new_token := encode(gen_random_bytes(24), 'hex');
  v_new_id := gen_random_uuid();

  INSERT INTO public.cinora_participants (
    id, room_code, session_token, display_name, avatar_id, accent_color, is_host, is_ready, is_online
  ) VALUES (
    v_new_id, v_code, v_new_token, left(trim(p_display_name), 32), p_avatar_id, p_accent_color, FALSE, FALSE, TRUE
  );

  INSERT INTO public.cinora_messages (room_code, participant_id, display_name, avatar_id, content, kind)
  VALUES (v_code, NULL, 'CINORA', p_avatar_id, left(trim(p_display_name), 32) || ' joined the room.', 'system');

  UPDATE public.cinora_rooms SET updated_at = NOW() WHERE code = v_code;

  RETURN jsonb_build_object('ok', TRUE, 'rejoined', FALSE, 'participant_id', v_new_id, 'session_token', v_new_token);
END;
$$;

GRANT EXECUTE ON FUNCTION public.cinora_join_room(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- ─── 5. EXPIRED ROOM CLEANUP HELPER ──────────────────────────────

CREATE OR REPLACE FUNCTION public.cleanup_expired_cinora_rooms()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER;
BEGIN
  DELETE FROM public.cinora_rooms WHERE expires_at <= NOW();
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

-- ─── 6. OPTIONAL FREE STORAGE BUCKET FOR VIDEOS & SUBTITLES ──────
-- (Free tier supports files up to 50 MB each; for larger movies use Screen Mirroring!)

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('cinora-media', 'cinora-media', TRUE, 52428800)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "cinora_media_select" ON storage.objects;
CREATE POLICY "cinora_media_select" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'cinora-media');

DROP POLICY IF EXISTS "cinora_media_insert" ON storage.objects;
CREATE POLICY "cinora_media_insert" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'cinora-media');

DROP POLICY IF EXISTS "cinora_media_update" ON storage.objects;
CREATE POLICY "cinora_media_update" ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'cinora-media')
  WITH CHECK (bucket_id = 'cinora-media');
