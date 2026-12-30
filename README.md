# Community Driven Content Management

Websites that anyone can help edit. The content is JSON, markdown and images in a GitHub repo, and GitHub Actions turns it into static pages.

The idea was [first used in 2017](https://github.com/iambriansreed/community-driven-content-management), when 35 people kept the Revolution Conference website up to date through pull requests.

- [`template`](template): the content of the starter website, an imaginary design conference
- [`themes`](themes): four designs for it
- [`site`](site): [cdcm.iambrian.com](https://cdcm.iambrian.com), built with CDCM
- [`demo`](demo): what [demo.cdcm.iambrian.com](https://demo.cdcm.iambrian.com) adds to the conference, to show three designs side by side
- [`action.yml`](action.yml): the GitHub Action that checks and builds a website
- [`docs/content-format.md`](docs/content-format.md): how content is organized, and how layouts say what can be edited
- [`packages/core`](packages/core): reads and checks content, in Node and in the browser
- [`packages/cli`](packages/cli): the builder and the local preview
- [`packages/extension`](packages/extension): the Chrome extension, an editor for these websites on github.com
- [`examples/revconf-2017`](examples/revconf-2017): layouts for the 2017 conference content

## Preview or check a website

You need Node 22.12 or newer. There is nothing to install:

```
npx github:iambriansreed/cdcm dev      # preview at localhost:4000
npx github:iambriansreed/cdcm check    # list mistakes
```

## Develop

```
npm install
npm test             # build and run the tests
npm run dev          # preview the starter website
node action/bin.js dev site    # preview cdcm.iambrian.com, for a conference
npm run example      # check the real 2017 content (downloads it the first time)
```

`npm run example` ends with an error code on purpose: the 2017 content has real mistakes in it.

To try the extension, run `npm run build`, then choose `packages/extension/dist` with **Load unpacked** in `chrome://extensions`. `node packages/extension/test/chrome.cjs` runs it in a browser against a stand-in for GitHub. It needs Playwright.

`action/cdcm.js` is built from `packages` and committed, because GitHub runs an Action straight from the repo. Run `npm run build` and commit it with your change.

Two repos are made from this one: `cdcm-template` and `cdcm-demo`. `node scripts/export.js` puts their files together.
