import { Link } from "wouter";
import { Helmet } from "react-helmet-async";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export default function TermsAndConditions() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0F2027] via-[#203A43] to-[#2C5364] text-white py-10">
      <Helmet>
        <title>Terms & Conditions — Kanche King</title>
        <meta
          name="description"
          content="Read the rules of Kanche King: how marbles, PvP wins, tournaments, Reward Points, and the Victory Spin Wheel work. No real money is involved anywhere in the game."
        />
        <link rel="canonical" href="https://kancheking.com/terms" />
        <meta property="og:title" content="Terms & Conditions — Kanche King" />
        <meta property="og:url" content="https://kancheking.com/terms" />
      </Helmet>
      <div className="container max-w-4xl mx-auto px-5">
        <Link href="/">
          <Button variant="ghost" className="mb-6 flex items-center gap-2">
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Button>
        </Link>

        <div className="backdrop-blur-lg bg-black/40 rounded-2xl border border-primary/20 p-8 space-y-8">
          <h1 className="text-4xl font-bold text-primary mb-8">Terms & Conditions</h1>
          <p className="text-sm text-gray-400">Last updated: {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })}</p>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">1. Logging In</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>You can start playing with one tap after confirming that you are 18 or older. No email is needed to start: we give you a player ID and a display name, and you can play every mode.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>To save your account for good, to claim a gift, or to redeem Reward Points for goodies or vouchers, you verify your email with a 6-digit one-time code (OTP) and your date of birth (18+). There's no password to create or remember.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Once you have verified your email, your account, marbles and progress are tied to that email, so switching phones won't wipe your progress as long as you can access that inbox. If you never verify an email, your progress is kept only on the phone you started on, and if you uninstall the app or clear its data we cannot restore it.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Redeeming Reward Points for a catalog item requires a second, separate OTP sent to your email at the time of redemption, as an extra confirmation step.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">2. Age Requirements</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Kanche King is intended for players aged <strong>18 and above</strong>. We ask you to confirm this before you start playing, and we check your date of birth when you verify your account (needed to claim gifts or redeem points).</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>By starting to play or creating an account, you're confirming that you are 18 or older.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>There is no real money, gambling, or wagering anywhere in Kanche King. It's a traditional Indian marble-guessing game — Kali Jotta — built around skill and a bit of luck, nothing more.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">3. How a Round Works</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>One player hides a handful of marbles (anywhere from 1 to 20) in a closed fist.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>The other player guesses whether that count is Odd (Kali) or Even (Jotta).</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Guess right, and the marbles wagered that round come to you. Guess wrong, and they go the other way.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>You choose how many marbles to wager each round, up to whatever you currently have.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">4. Marbles — What Counts Where</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Every new account starts with 150 free marbles to play with.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>PvP Win Marbles (marbles you earn only by beating other real players) are the ones that decide your leaderboard rank.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Marbles earned by beating the AI, watching ads, or converting Reward Points are great for continuing to play and can be used to enter tournaments, but they don't move your leaderboard rank.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>None of this has any real-world money value. Marbles can't be bought with cash and can't be cashed out.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">5. Playing Against the AI</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Your AI opponent starts at 150 marbles and grows stronger the more you beat it — the first time you fully defeat it, it comes back next time with 200; every defeat after that adds another 100.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>If the AI beats you instead, it simply keeps whatever it won and starts your next match at that level — think of it as a rival that remembers, rather than resetting every time.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>This difficulty is personal to your account — other players face their own version of the AI, growing at their own pace.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Fully defeating the AI opens the Victory Spin Wheel for a bonus prize (see Section 8).</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">6. Tournaments</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>A tournament has 2, 4, 8 or 16 players. Entering costs a fixed number of marbles that depends on the tournament you choose (250, 500, 750, 1,000 or 1,500). The entry fee is taken from your marble balance when you join, so you need that many marbles available.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Matches inside a tournament are played for the tournament result, not for the marbles in your wallet.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>The tournament winner receives the full prize pool (all the entry fees together) as marbles, plus Reward Points equal to the prize pool minus their own entry fee. Winning a tournament can also earn a partner voucher (see section 16).</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>You can leave a tournament and get your entry fee back only while it has not started. Once it has started, the entry fee cannot be refunded.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span><strong>Example:</strong> two players join a 2-player tournament with a 250 marble entry fee, so the prize pool is 500 marbles. A player who had 500 marbles has 250 left after joining. If that player wins, they receive the 500 marble prize pool and end up with 750 marbles, plus 250 Reward Points (the 500 prize pool minus their own 250 entry fee). The other player simply loses their 250 entry fee. In a bigger tournament the prize pool and the Reward Points are bigger, because they depend on how many players join.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">7. Reward Points</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Daily login: +20 points just for showing up each day.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Active play: +30 points after 30 minutes of genuinely playing (completing rounds, not just leaving the tab open), and +50 points at the one-hour mark. After that you earn +30 points for every further half hour of active play.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Beating the AI: +25 points each time.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>PvP rounds: every round you win adds 5 points and every round you lose takes away 5 points.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Monthly #1 on the leaderboard: +500 points, awarded to whoever holds rank #1 at the start of the month.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Winning a tournament: Reward Points equal to the prize pool minus your own entry fee (see section 6).</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">8. The Victory Spin Wheel</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Fully defeating an opponent — AI or player — unlocks a spin for a bonus prize: extra marbles, bonus points, or better luck next time.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>You can claim your prize immediately or leave it for later — unclaimed prizes wait for you in your Profile page under "Unclaimed Rewards" until you come back for them.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>A prize only actually lands in your account once you claim it — spinning the wheel alone doesn't credit anything.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">9. Watching Ads for Marbles</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Four ad packs are available in the Shop, each watched fully (no skipping) in exchange for marbles.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Each of the four packs can be claimed once per calendar day — this resets at midnight.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>A short pause is built in between ads within a pack, in line with ad network policies.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">10. Shop & Redeeming Rewards</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span><strong>Goodies and vouchers from Kanche King:</strong> Goodies and vouchers will be added to the catalog only after Kanche King reaches 10,000 downloads on Google Play (when our Google Play listing shows 10K+ downloads). Until then, you keep earning Reward Points and can convert them into marbles in the Shop at any time. We will announce in the app and on this page when goodies and vouchers are added. Partner vouchers (see section 16) work separately and are not affected.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Reward Points can be converted into marbles at fixed rates directly in the Shop.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Premium catalog items, refreshed periodically by the admin team, can be redeemed with Reward Points — this requires confirming a one-time code sent to your email before the redemption goes through.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Everything in the Shop runs on Reward Points and marbles only. There is no way to spend real money in Kanche King.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">11. Leaderboard</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Ranking is based purely on PvP Win Marbles and updates roughly every ten seconds.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>The board shows the current top 20 players; your own rank and marble count are always shown separately, even if you're outside the top 20.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">12. Referrals</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Every player gets a personal referral code to share.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>When someone joins using your code, you receive 50 marbles as a thank-you.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">13. Weekly Lucky Winner</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Every week we pick one player at random as the Weekly Lucky Winner and send them a gift. It is free to take part: no purchase, payment or entry fee is needed.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Only registered players (not guests) who are 18 or older, with an account in good standing, can take part.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>To qualify for a week (Monday to Sunday, India time), play at least the minimum active time per day, on at least the number of days, shown on the Winners page. The Winners page always shows the current requirement and your own progress. If we change the requirement, the new one is shown on the Winners page before the week it applies to starts.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Only active time spent on a game screen counts. Leaving the app open or idle does not count. Using more than one account, or using bots, scripts or other tricks to add play time, is not allowed, and we may disqualify such accounts.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>The winner is chosen by a random draw among all players who qualified for that week. The draw is run automatically after the week ends. There is one winner per week. A player who has already won the Weekly Lucky Winner gift in a calendar month cannot be picked again in that same month; from the 1st of the next month the player can be picked again. Our decision on the draw is final.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span><strong>When the contest starts:</strong> The Weekly Lucky Winner contest will start only after Kanche King reaches 10,000 downloads on Google Play (when our Google Play listing shows 10K+ downloads). No weekly winners are selected and no gifts are given before that. When it starts, we will announce the start date in the app and on the Winners page. Only weeks (Monday to Sunday) that begin on or after the start date count, and playing before the start date does not make anyone eligible.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Gifts are goodies (small gift items) or vouchers. We decide what the gift is. Gifts are never paid out in cash, can't be exchanged for cash, can't be transferred, and may be replaced with a similar gift if the original isn't available.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>The winner's display name and Player ID are shown publicly on the Winners page, and may also be shared on Kanche King's social media pages. By taking part, you agree to this. We never show your email address, phone number or home address.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>We announce the winner in the game and on the Winners page by Player ID. To claim the gift the winner must verify their email and date of birth in the game (the "Claim" button) and send their delivery details within 7 days of the announcement, or we may choose another winner. Physical gifts are delivered within India only.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>If any tax applies to a gift under the law, it is the winner's responsibility.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>This giveaway is not sponsored, endorsed or run by Google or Apple.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>The Monthly Winners (see section 14) and the monthly reward for the player ranked #1 on the Leaderboard (see section 11) are separate from the Weekly Lucky Winner.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">14. Monthly Winners</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Every month we choose 3 players as Monthly Winners, one in each category: Player vs AI, Challenge Friend (room code or invite) and Random Players. Each winner gets a gift. It is free to take part: no purchase, payment or entry fee is needed.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Only registered players (not guests) who are 18 or older, with an account in good standing, can take part.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>In each category, the winner is the player who wins the most completed games in that calendar month (India time). A game is completed when one player has no marbles left. A game that is left in the middle does not count. Tournament games and games played as a guest do not count.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>A player needs at least the minimum number of completed wins shown on the Winners page to qualify. If more than one player has the same highest number of wins, one of them is chosen at random.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>A player can win in only one category in a month. If the same player is the best in more than one category, the next best qualified player wins the other category.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>You are free to play as many games as you like, against one player or many. Using more than one account, playing against your own accounts or friends only to collect wins, or using bots, scripts or other tricks is not allowed, and we may disqualify such accounts.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>The winners are chosen after the month ends and are checked by us before they are announced. Our decision is final.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span><strong>When the contest starts:</strong> The Monthly Winners contest starts at the same time as the Weekly Lucky Winner contest, only after Kanche King reaches 10,000 downloads on Google Play (when our Google Play listing shows 10K+ downloads). No monthly winners are selected before that, and only calendar months that begin on or after the start date count.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>The rules about gifts, showing the winner's name and Player ID publicly, contacting the winner, delivery and tax in section 13 apply to Monthly Winners in the same way.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">15. Fair Play</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Exploiting bugs, using bots, or manipulating the app to earn marbles or points outside of genuine gameplay isn't allowed, and accounts found doing this may be suspended or banned.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>We may adjust rules, rewards, or the catalog as the game evolves — this page will always reflect the current version.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Reward Points and marbles exist only inside Kanche King. They can't be transferred, sold, or withdrawn as cash.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Playing Kanche King means you're agreeing to the terms on this page.</span></li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-primary mb-4">16. Partner Vouchers (Brand Offers)</h2>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><span className="text-primary">•</span><span>Some wins can earn a partner voucher: fully defeating another player in Challenge Friend or Random Players, winning a tournament, and every third time you fully defeat the AI in one calendar day.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Partner vouchers are discount offers or codes from other brands. They are not made, sold or paid for by Kanche King, and the brand's own terms apply (for example minimum spend and expiry date).</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Offers can change or end at any time, an offer may not always be available when you win, and a partner voucher has no cash value. Any time limit to use or claim a voucher is shown in your Profile.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>When you use a partner link, Kanche King may earn a small commission from the brand, at no extra cost to you.</span></li>
              <li className="flex gap-3"><span className="text-primary">•</span><span>Partner vouchers are separate from the goodies and vouchers that Kanche King itself offers (sections 10, 13 and 14), which start only after 10,000 downloads on Google Play.</span></li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
