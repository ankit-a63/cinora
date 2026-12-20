import React from 'react';
import { Link } from 'react-router-dom';

export const PrivacyPage: React.FC = () => {
  return (
    <div className="min-h-screen pt-28 pb-24 px-4 sm:px-6 lg:px-8">
      <article className="mx-auto max-w-3xl space-y-10 text-sm leading-relaxed text-zinc-400">
        <header className="space-y-3 border-b border-white/10 pb-8">
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-violet-400">
            Privacy Policy
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
            Clear, minimal data handling.
          </h1>
          <p className="text-xs text-zinc-500 font-mono">Last updated: December 2026</p>
        </header>

        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-white">1. Guest Sessions Only</h2>
          <p>
            CINORA does not require email addresses, passwords, phone numbers, or social logins.
            When you create or join a room, we generate a random session token stored in your
            browser’s local storage so you can reconnect if your network drops.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-white">
            2. Live Camera & Microphone Streams
          </h2>
          <p>
            Video, audio, and screen-mirroring streams use WebRTC encryption directly between the
            two browsers in your room. Media is not recorded, analyzed, or stored by the CINORA
            backend. If you deploy a TURN relay server, encrypted packets traverse that relay only
            when direct peer-to-peer traversal is blocked by a strict firewall or NAT.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-white">
            3. Temporary Room Data & Uploaded Files
          </h2>
          <p>
            Room metadata, participant display names, chat messages, and uploaded video/subtitle
            files are saved inside the server’s local SQLite database and `uploads/` directory solely
            to keep your room synchronized. Expired rooms and their associated files are deleted
            automatically by the server’s cleanup job.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-white">
            4. Local Preferences & Reset Control
          </h2>
          <p>
            Your avatar, preferred cinema theme, graphics quality, sound toggles, and device choices
            are stored only in your browser’s `localStorage`. You can wipe them at any time from{' '}
            <Link to="/settings" className="text-violet-300 underline underline-offset-4">
              Settings
            </Link>
            .
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-white">5. Third-Party Embeds</h2>
          <p>
            When you voluntarily load a YouTube link, playback is rendered via the official YouTube
            IFrame API and is governed by Google/YouTube’s own terms and privacy policies.
          </p>
        </section>
      </article>
    </div>
  );
};
