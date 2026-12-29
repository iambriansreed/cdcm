# Community Driven Content Management

Websites that anyone can help edit. The content is JSON, markdown and images in a GitHub repo, and GitHub Actions turns it into static pages.

The idea was [first used in 2017](https://github.com/iambriansreed/community-driven-content-management), when 35 people kept the Revolution Conference website up to date through pull requests.

- [`docs/content-format.md`](docs/content-format.md): how content is organized, and how layouts say what can be edited
- [`packages/core`](packages/core): reads and checks content, in Node and in the browser
- [`examples/revconf-2017`](examples/revconf-2017): layouts for the 2017 conference content

Still to come: a website template with the GitHub Action that builds it, and a Chrome extension for editing on GitHub.

## Develop

You need Node 22.12 or newer.

```
npm install
npm test             # build and run the tests
npm run example      # check the real 2017 content (downloads it the first time)
npx cdcm check .     # check a site in any folder
```

`npm run example` ends with an error code on purpose: the 2017 content has real mistakes in it.
