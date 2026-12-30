---
title: Get started
description: Make a website from the CDCM template and publish it on GitHub Pages.
---

You need a free GitHub account. You don't need to install anything.

## 1. Copy the template

[Make a repo from the template](https://github.com/new?template_name=cdcm-template&template_owner=iambriansreed). Give it a name and choose **Public**, because free accounts can only publish public repos.

The name you give the repo decides the address of the website:

| Name the repo | And it's published at |
| --- | --- |
| Anything, such as `my-conference` | `your-name.github.io/my-conference/` |
| `your-name.github.io`, with your own username | `your-name.github.io` |
| `org-name.github.io`, in an organization | `org-name.github.io` |

Each account gets one website at the short address, and as many as it likes at the longer ones.

If the website belongs to a group, or you want its name in the address instead of yours, [create an organization](https://github.com/account/organizations/new) first. The free plan is enough. Then choose the organization as the **Owner** when you make the repo.

## 2. Turn on publishing

In your new repo, go to **Settings**, then **Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**.

## 3. Publish it

Go to **Actions**, open **Publish website** and press **Run workflow**. When it finishes, the address is under **Settings**, then **Pages**.

You only do this once. From now on, every change you accept is published by itself.

## 4. Make it yours

The easy way is [the Chrome extension](extension.md), which gives you a form for everything on the site. Without it, open a file on GitHub, press the pencil, change something and save.

| To change | Open |
| --- | --- |
| The name, dates, city and ticket link | `_data/site.json` |
| The schedule | `_data/schedule.json` |
| A talk | `talks` |
| A speaker | their folder in `people` |
| A sponsor | their folder in `sponsors` |
| Any other page | `pages` |

## 5. Ask people to help

Every page about a talk, a person or a sponsor has a **Suggest a change to this page** link at the bottom. Send your speakers a link to their own page and ask them to fix it. With [the Chrome extension](extension.md) they get a form instead of a file.

GitHub tells you when somebody suggests something. Look it over, and press **Merge** to publish it.

## For developers

You can preview the site on your own computer with Node 22.12 or newer:

```
npx github:iambriansreed/cdcm dev
```

To change the design, or to add new kinds of content, read about [the content format](https://github.com/iambriansreed/cdcm/blob/main/docs/content-format.md) and [themes](https://github.com/iambriansreed/cdcm/blob/main/themes/README.md).
