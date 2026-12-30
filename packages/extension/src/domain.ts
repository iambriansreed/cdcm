// A domain of their own: what to fill in where they bought it, and how far it is
import { GitHubError, type GitHub, type Repo } from './github.ts';

/** what they mean, from whatever they paste. undefined when it can't be a domain */
export function domainOf(text: string): string | undefined {
    const host = text.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#:].*$/, '').replace(/\.$/, '');
    const label = '[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?';
    if (host.length > 253 || !new RegExp(`^(${label}\\.)+(xn--[a-z0-9-]+|[a-z]{2,})$`).test(host)) return;
    // GitHub has these already
    return /(^|\.)github\.(io|com)$/.test(host) ? undefined : host;
}

/** where a registrar's own part begins: iambrian.com, or example.co.uk */
function rootOf(domain: string) {
    const parts = domain.split('.');
    const isDouble = parts.length > 2 && /^(co|com|org|net|gov|edu|ac|or|ne)\.[a-z]{2}$/.test(parts.slice(-2).join('.'));
    return parts.slice(isDouble ? -3 : -2).join('.');
}

export type DnsRecord = { type: 'A' | 'CNAME'; host: string; value: string };

// docs.github.com/pages, "Managing a custom domain"
const ADDRESSES = ['185.199.108.153', '185.199.109.153', '185.199.110.153', '185.199.111.153'];

export function recordsFor(domain: string, owner: string): { root: string; records: DnsRecord[] } {
    const root = rootOf(domain);
    const home = `${owner.toLowerCase()}.github.io`;
    const host = domain === root ? '' : domain.slice(0, -root.length - 1);
    // GitHub sends www to the short one, and the other way around
    if (!host || host === 'www')
        return { root, records: [...ADDRESSES.map((value): DnsRecord => ({ type: 'A', host: '@', value })), { type: 'CNAME', host: 'www', value: home }] };
    return { root, records: [{ type: 'CNAME', host, value: home }] };
}

export type DomainStage =
    /** the records aren't there yet, or GitHub hasn't seen them */
    | 'records'
    /** GitHub makes the certificate */
    | 'certificate'
    | 'ready'
    /** GitHub doesn't tell */
    | 'unknown';

/** looks how far it is, and turns on https as soon as that's possible */
export async function domainStage(github: GitHub, repo: Repo): Promise<DomainStage> {
    const website = await github.website(repo);
    if (website.isSecure && website.isCertified) return 'ready';
    let leadsHere: boolean | undefined;
    try {
        leadsHere = await github.domainCheck(repo);
    } catch (error) {
        if (error instanceof GitHubError && [403, 404].includes(error.status)) return 'unknown';
        throw error;
    }
    if (!leadsHere) return 'records';
    if (!website.isCertified) return 'certificate';
    try {
        await github.secure(repo);
        return 'ready';
    } catch (error) {
        // GitHub says it has the certificate a moment before it does
        if (error instanceof GitHubError && [404, 409, 422].includes(error.status)) return 'certificate';
        throw error;
    }
}
