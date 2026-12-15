# Meta Ad Analysis: Scale or Kill for Meta Ads

A free dashboard that tells you which Meta ads to **scale**, **keep testing**, or **kill**. It uses simple statistics instead of gut feel.

- **Chart 1: Scale or Kill.** Each dot is an ad: spend (log scale) vs. CPA. The green and red curves show where you can be confident, say 90% sure, that an ad beats or misses your target CPA. Drag the target line, or use the sliders, to see verdicts update live.
- **Chart 2: Reach cost vs. CPA.** Bubble size is reach. Ads are split at the account medians of CPMr (cost per 1,000 people reached) and CPA into four groups: Efficient growth, Reach play, Precision and Kill candidate.
- **Table and export.** Every ad with its verdict, the probability it beats your target, and its reach group. You can download it as a CSV.

Everything runs in your browser. There's no server, no sign-up and no tracking. Your token and data never leave your computer, except for calls straight to Meta's API.

## Get started

1. Click **Code → Download ZIP** on this page, then unzip it.
2. Double-click **`index.html`**. It opens in your browser.
3. Choose how to bring in your ads:
   - **Connect Meta Ads.** Paste an access token. Step-by-step instructions for getting one are built into the app.
   - **Upload a CSV.** Export the Ads tab from Ads Manager and drop the file in.
   - **Try sample data.** 140 made-up ads to explore.

> Prefer not to download anything? Fork this repo, turn on **Settings → Pages** (deploy from the `main` branch), and the same app runs at `https://<you>.github.io/<repo>/`.

## Features

- **Conversion event picker.** Purchases, leads, registrations, custom conversions, or any column in your CSV. Click **Set as default** to make it the one that loads next time.
- **Adjustable target CPA and confidence.** These are saved separately for each conversion event.
- **Show/hide inactive ads.** By default only ads that are currently delivering are shown.
- **Remembers your last data source.** It reconnects to Meta, or reopens your last CSV, automatically.
- **Light and dark mode.** Follows your system setting.

## Connecting Meta: what you need

A Meta access token with the **`ads_read`** permission. It's read-only, so this app can't change anything in your account. The app walks you through two ways to get one:

| | Only the accounts you pick (recommended) | Quick |
|---|---|---|
| Which ad accounts it can see | **Only the ones you assign** | Every ad account your Facebook login can access |
| How | Business Settings → System users → *Assign assets* → *Generate new token* | Graph API Explorer → Access Token Debugger → *Extend* |
| Lasts | Doesn't expire (revoke any time) | ~60 days |
| Needs | Admin access to the Business portfolio | Nothing extra |

Both need a free Meta developer app first. In the app's **Use cases** step, choose **Ads and monetization → Measure ad performance data with Marketing API**.

### System user setup (recommended)

1. **Business Settings → Users → System users → Add.** Name it (e.g. "Meta Ad Analysis") and give it the **Employee** role.
2. **Assign assets → Ad accounts.** Tick only the accounts you want, with **View performance** access.
3. **Accounts → Apps → your app → Assign people.** Add the system user with **Develop app**. Skip this and token generation says "No permissions available". Don't use **Add** here; your app is already owned by the portfolio if you picked it during app creation.
4. **System users → your system user → Generate new token.** Pick your app, set expiration to **Never**, tick only `ads_read`.

**Permissions checklist**

| Where | Set it to | Leave off |
|---|---|---|
| System user role | **Employee** | Admin |
| Ad account access (Assign assets) | **View performance**, only on accounts you want | Manage campaigns, Full control, other accounts |
| App role (Apps → Assign people) | **Develop app** | Full control / Manage app |
| Token permissions | **`ads_read` only** | `ads_management`, `business_management`, everything else |
| Token expiration | **Never** | (60 days works but needs redoing) |

With these settings the token can read reports for the accounts you picked, and nothing else.

If you tick **Remember this token**, it's stored in your browser's local storage. Otherwise it's kept only until you close the tab. **Forget saved token & settings** at the bottom of the app wipes everything.

## CSV format

Export from **Ads Manager → Ads tab → Reports → Export table data → .csv**. The app looks for these columns:

| Column | Required |
|---|---|
| Ad name | ✅ |
| Amount spent | ✅ |
| Reach | ✅ |
| At least one conversion column (Results, Purchases, Leads, …) | ✅ |
| Ad delivery | Optional; needed for the show/hide inactive toggle |
| Campaign name, Ad set name, Impressions | Optional |

There's a made-up example in [`samples/sample-ads-manager-export.csv`](samples/sample-ads-manager-export.csv).

## How the verdicts work

Each ad's conversions are modelled as a Poisson process. An ad whose true CPA equals your target averages one conversion per *target* of spend. With a weak Gamma prior, an ad that spent **S** and got **k** conversions has:

```
P(true CPA < target) = 1 − P(k + 1, S / target)
```

where `P` is the regularized lower incomplete gamma function.

- **Scale** if that probability is ≥ your confidence level.
- **Kill** if it's ≤ 1 − confidence.
- **Test** otherwise.

The curves on Chart 1 are those cut-offs solved at every spend level. Both curves converge on the target as spend grows, because more spend means more certainty. At 90% confidence, an ad with zero conversions is killed after spending about 2.3× the target.

This is a decision aid, not a guarantee. It doesn't know about attribution windows, creative fatigue, or ads that feed other ads (e.g. prospecting that fuels retargeting).

## Project layout

```
index.html          the app
css/app.css         styles
js/stats.js         verdict math
js/charts.js        SVG charts (no libraries)
js/sources.js       Meta Marketing API + CSV parsing
js/sample.js        made-up demo data
js/app.js           UI wiring
samples/            example CSV export
```

There are no dependencies and no build step. Edit a file and refresh.

## Contributing

Issues and PRs welcome. Ideas: new-vs-returning customer CPA (for Advantage+ shopping campaigns), ROAS mode, custom date ranges, and grouping by ad set or campaign.
