import { Capacitor } from "@capacitor/core";

export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.kancheking.app";

// "Download from Google Play" block for the website's landing page.
//  - Desktop/laptop: a QR code that a phone can scan.
//  - Android phone/tablet: a big Google Play button (a QR can't be scanned on the same phone).
//  - iPhone/iPad: a short note that the app is Android-only for now.
//  - Inside the Android app itself: nothing (the person already has it).
export default function DownloadApp() {
  if (Capacitor.isNativePlatform()) return null;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);

  return (
    <div className="container max-w-4xl mx-auto px-4 md:px-5 mt-6 md:mt-10" data-testid="section-download-app">
      <div className="marble-glass rounded-2xl p-5 md:p-8 border border-[#FFD666]/40">
        <div className="flex flex-col md:flex-row items-center gap-6 md:gap-10">
          <div className="flex-1 text-center md:text-left">
            <h2 className="text-xl md:text-3xl font-bold text-[#FFD666] mb-2">Get the Kanche King app</h2>
            <p className="text-white/85 text-sm md:text-base leading-relaxed">
              Play <strong>Kanche King - Kali Jotta</strong> on your Android phone. Free to download on Google Play.
            </p>
            <p className="text-white/70 text-sm md:text-base mt-1">कंचे किंग - काली जोटा, Google Play पर फ्री।</p>

            {isAndroid && (
              <a
                href={PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2BD36B] to-[#00D9FF] px-6 py-3 text-base md:text-lg font-bold text-black shadow-lg hover:opacity-90 transition-opacity"
                data-testid="button-download-play-store"
              >
                <span>▶</span> Get it on Google Play
              </a>
            )}
            {isIOS && (
              <p className="mt-4 text-sm text-white/75" data-testid="text-ios-note">
                The app is available for Android only right now. You can still play in your browser.
              </p>
            )}
            {!isAndroid && !isIOS && (
              <p className="mt-4 text-sm text-white/75">
                Scan the code with your phone camera, or{" "}
                <a
                  href={PLAY_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-[#00D9FF]"
                  data-testid="link-play-store-text"
                >
                  open the Google Play page
                </a>
                .
              </p>
            )}
          </div>

          {!isAndroid && !isIOS && (
            <div className="shrink-0 text-center">
              <img
                src="/play-store-qr.png"
                alt="QR code to download Kanche King from Google Play"
                width={200}
                height={200}
                className="rounded-xl bg-white p-2 w-40 h-40 md:w-48 md:h-48"
                data-testid="img-play-store-qr"
              />
              <p className="mt-2 text-xs text-white/70">Scan to download</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
