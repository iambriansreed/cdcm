---
title: Get started
description: Make a website from the CDCM template and publish it on GitHub Pages.
---

You need a free GitHub account. You don't need to install anything.

## 1. Copy the template

[Make a repo from the template](https://github.com/new?template_name=cdcm-template&template_owner=iambriansreed). Give it a name and choose **Public**, because free accounts can only publish public repos.

The name you give the repo decides the address:

- With any name, such as `my-conference`, it's published at `your-name.github.io/my-conference/`.
- With the name `your-name.github.io`, using your own username, it's published at `your-name.github.io`. Each account gets one of these.

If the website belongs to a group, or you want its name in the address instead of yours, [create an organization](https://github.com/account/organizations/new) first. The free plan is enough. Then choose the organization as the **Owner** when you make the repo, and name it `org-name.github.io` to publish at `org-name.github.io`.

## 2. Put it online

Add [the Chrome extension](extension.md), go to your new repo and press **Edit this website**, then **Put it online**. A minute later your website is there, and the editor gives you the link.

If the repo belongs to an organization, GitHub asks which ones the extension may use while you connect it. Press **Grant** next to yours.

You only do this once. From now on, every change you accept is published by itself.

To do it without the extension:

1. In your repo, go to **Settings**, then **Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**.
2. Go to **Actions**, open **Publish website** and press **Run workflow**. When it finishes, the address is under **Settings**, then **Pages**.

## 3. Make it yours

The extension has a form for everything on the site. Without it, open a file on GitHub, press the pencil, change something and save.

| To change | Open |
| --- | --- |
| The name, dates, city and ticket link | `_data/site.json` |
| The schedule | `_data/schedule.json` |
| A talk | `talks` |
| A speaker | their folder in `people` |
| A sponsor | their folder in `sponsors` |
| Any other page | `pages` |

## 4. Ask people to help

Every page about a talk, a person or a sponsor has a **Suggest a change to this page** link at the bottom. Send your speakers a link to their own page and ask them to fix it. With [the Chrome extension](extension.md) they get a form instead of a file.

GitHub tells you when somebody suggests something. Look it over, and press **Merge** to publish it.

## For developers

You can preview the site on your own computer with Node 22.12 or newer:

```
npx github:iambriansreed/cdcm dev
```

To change the design, or to add new kinds of content, read about [the content format](https://github.com/iambriansreed/cdcm/blob/main/docs/content-format.md) and [themes](https://github.com/iambriansreed/cdcm/blob/main/themes/README.md).
