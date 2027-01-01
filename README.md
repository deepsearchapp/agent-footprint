![Agent Footprint: the sole of a sneaker with a fingerprint for its tread](art/cover.jpg)

# Agent Footprint

An agent can read all your public pages in a minute and put them side by side. So can anyone else. **Do you know what they show together?**

Agent Footprint checks the pages you list as your own. It finds contact details you forgot about, including ones that never appear on screen, and an employer or place that no longer matches your other pages. If you have an account you keep separate, it looks for whatever connects it to the others.

[DeepSearch](https://deepsearch.app) · MIT · Node.js 22+ · No keys or dependencies · [Agent instructions](SKILL.md)

## Try it offline

```sh
git clone --depth 1 --branch v1.1.3 https://github.com/deepsearchapp/agent-footprint.git
cd agent-footprint
node src/cli.js demo
```

Mara Finch is a fictional baker who also writes anonymous bakery reviews. Her review site never mentions her name. But she uses one analytics account for both sites, and its ID is in the code of each.

```text
Agent Footprint · 4 pages · 4 to review

crumbs.example  (keep apart)
  ✗ Same tracking ID as marafinch.example: G-••••MB5
      not visible on the page, found in the page source

marafinch.example
  ✗ Phone number: ••••42
      not visible on the page, found in the structured data

social.example/@marafinch
  ✗ Birthday: day and month
      in the text

Your pages disagree
  ✗ Employer
      marafinch.example: Tern Bakery
      social.example/@marafinch: Tern Bakery
      recipes.example/marafinch: Old Mill Bakery

Also public
  names      Mara Finch
  places     Port Ellery
  employers  Tern Bakery · Old Mill Bakery
  accepted   h•••@marafinch.example
  links      marafinch.example ↔ social.example/@marafinch
```

To give it to your agent as a skill, run `npx skills add deepsearchapp/agent-footprint` in your project.

## Check your own pages

**1. List them.** `--mine` confirms that every page is yours.

```sh
node src/cli.js init me.json https://github.com/you https://you.example --mine
```

**2. Add what matters to you.** All of these are optional.

```json
{
  "version": 1,
  "mine": true,
  "key": "made by init",
  "private": ["Harbour Row", "202 555 0142"],
  "profiles": [
    {"url": "https://you.example", "accept": ["email"]},
    {"url": "https://github.com/you", "commits": true},
    {"url": "https://social.example/@you", "file": "pages/social.html"},
    {"url": "https://reviews.example", "apart": true, "private": ["Your Name"]}
  ]
}
```

| | |
| --- | --- |
| **private** | Words that shouldn't be on any of your pages, or on one page. An old street, a school, a phone number. Capitals, accents and punctuation don't matter, and a phone number is found with or without its country code. If a word changes in your language, as Kraków does in "w Krakowie", list each form. |
| **accept** | Details you show on purpose: `email`, `phone`, `address` or `birthday`. |
| **apart** | A page that shouldn't be connected to the others. |
| **commits** | For a GitHub profile. Reads the latest 100 commits in each of your five most recently updated repositories, and your own latest 100 where other people commit more. Finds your name and email there, and commits made under a name, email or username from your other pages. |
| **file** | A saved copy to read instead of the live page. The path is relative to the list. |

**3. Check.**

```sh
node src/cli.js check me.json
```

Some sites turn the tool away, show it a sign-in page or load everything with JavaScript, which it doesn't run. The report says so, and **a page it couldn't read never counts as clean.** Open that page in a private window of Chrome or Firefox, save it as **Webpage, Complete** and add the HTML file as `file`. "HTML only" and Safari save the page as it was before the scripts ran.

**4. Check again later.** Save a report each time and compare the two.

```sh
node src/cli.js check me.json --json > before.json
node src/cli.js check me.json --json > after.json
node src/cli.js compare before.json after.json
```

## What it looks for

| | |
| --- | --- |
| **Contact details** | Emails, phone numbers, street addresses and birthdays. In the text, in links, and in the data that search engines and agents read. Phone numbers are recognized the way people write them in different countries, and emails also when Cloudflare hides them from scripts. |
| **Connections to a page you keep apart** | A link, your name, a username, an email, a phone number, a Gravatar picture made from the same email, or a shared Google Analytics, Tag Manager or AdSense ID. |
| **Disagreements** | A different employer or place from one page to the next. |

`--json` gives an agent the full report. `--fail-on-review` and `--fail-on-new` set exit code 1 when there's something to look at, so you can run a check on a schedule. Exit 0 means the check finished, and 2 means an error.

## Your data

The tool requests the pages in your list, signed out, and nothing else. It doesn't search for other accounts or follow links, and a redirect to another site is reported instead of followed. With `commits` it also asks GitHub's public API, up to 11 times for each profile. Requests go through the proxy in `HTTPS_PROXY` if there is one. If a cloud session limits network access, allow the sites in your list there first.

Reports mask emails, phone numbers, street addresses, birthdays and your private words, so your agent doesn't have to see them. **Names, employers, places and page addresses are shown.** Nothing is uploaded.

Your list says which accounts belong together. So does a report. `init` makes the list readable only by you, and git ignores JSON files in this folder. Anywhere else, keep both out of your repository. **If you ask an AI agent to run a check, its provider will see that list of pages too.** To keep a separate account from it, run the check yourself.

## What it can't tell you

- **That an account is anonymous.** No ties found means none of the ones in the table above. Writing style, photos, posting times, friends and old leaks can all give someone away.
- **What the site knows.** It sees what a signed-out visitor gets. Pages behind a login and older copies in web archives aren't checked.
- **Everything on a page.** Pages that load partly with scripts show more in a browser. It can't read text in pictures. Street addresses in ordinary text are only recognized in English, and so are birthdays. A phone number can be missed when nothing around it says that it's one, like eight digits in a row.
- **Whose detail it is.** An email in a comment on your page is still on your page. A business can have a good reason to show its address. Two unrelated sites can share an ID that came from their website builder, and a service can print its own phone number on everyone's page. Look before you remove something.

It's made for your own pages. Please don't list someone else's.

## Similar names

Other projects called agent-footprint measure what coding agents leave on your computer, such as files and disk use. They aren't related to this one.

## Development

`npm test` runs offline. `npm run test:live` reads four real pages, including Octocat, GitHub's demo account. Both pass on macOS with Node.js 22 and 24, and the offline tests also pass on Linux and Windows.

The [GitHub release](https://github.com/deepsearchapp/agent-footprint/releases/tag/v1.1.3) has a tarball for local installs. Run `npm install --offline --ignore-scripts ./deepsearchapp-agent-footprint-1.1.3.tgz` in your project, then `npx --no-install agent-footprint demo`. The project isn't on npm.
