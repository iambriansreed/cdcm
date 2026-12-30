/** the CDCM app on GitHub. Not a secret: it only names the app people sign in to */
export const CLIENT_ID = 'Ov23linpY8Sk5vLJgkos';

/**
 * enough to edit public repos and suggest changes to them, and to see which
 * organizations somebody is in. Nothing private in a repo, and no changes to an organization
 */
export const SCOPE = 'public_repo read:org';

/** what a new website starts from */
export const TEMPLATE = { owner: 'iambriansreed', name: 'cdcm-template' };
