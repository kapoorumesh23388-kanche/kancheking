import { useEffect, useState } from "react";

// Reads the site-wide Instagram / YouTube links (set once in the Admin panel,
// stored in the database) and shows them as small icons. Renders nothing if
// no link has been set.
export function useSocialLinks() {
  const [instagram, setInstagram] = useState(() => localStorage.getItem("socialInstagram") || "");
  const [youtube, setYoutube] = useState(() => localStorage.getItem("socialYoutube") || "");

  useEffect(() => {
    let alive = true;
    fetch("/api/settings/social")
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        setInstagram(d.instagram || "");
        setYoutube(d.youtube || "");
        try {
          localStorage.setItem("socialInstagram", d.instagram || "");
          localStorage.setItem("socialYoutube", d.youtube || "");
        } catch {
          /* ignore */
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  return { instagram, youtube };
}

export default function SocialLinks({ className = "" }: { className?: string }) {
  const { instagram, youtube } = useSocialLinks();
  if (!instagram && !youtube) return null;
  return (
    <div className={`flex justify-center items-center gap-6 ${className}`} data-testid="social-links">
      {instagram && (
        <a
          href={instagram}
          target="_blank"
          rel="noopener noreferrer"
          title="Instagram"
          aria-label="Instagram"
          className="text-pink-400 hover:text-pink-300 transition-colors"
          data-testid="link-instagram"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
            <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
            <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
          </svg>
        </a>
      )}
      {youtube && (
        <a
          href={youtube}
          target="_blank"
          rel="noopener noreferrer"
          title="YouTube"
          aria-label="YouTube"
          className="text-red-400 hover:text-red-300 transition-colors"
          data-testid="link-youtube"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
            <path d="m10 15 5-3-5-3z" />
          </svg>
        </a>
      )}
    </div>
  );
}
