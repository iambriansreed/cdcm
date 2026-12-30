import { CLIENT_ID } from './config.ts';
import { NotAllowed } from './github.ts';

/** what went wrong, with the way out if it's an organization's setting */
export const Mistake = ({ error }: { error: Error }) => (
    <p class="mistake" role="alert">
        {error.message}
        {error instanceof NotAllowed && <> <a href={`https://github.com/settings/connections/applications/${CLIENT_ID}`} target="_blank" rel="noopener">Open the access page</a></>}
    </p>
);
