const RESERVED_SUBDOMAINS = new Set(["www", "app", "api", "admin", "mail", "cdn"]);

export function extractTenantSubdomain(
  hostHeader: string | null,
  rootDomainInput = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "pegierp.com"
): string | null {
  if (!hostHeader) return null;
  const host = hostHeader.split(":")[0].trim().toLowerCase();
  const rootDomain = rootDomainInput.trim().toLowerCase();

  if (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === rootDomain ||
    host.endsWith(".vercel.app") ||
    !host.endsWith(`.${rootDomain}`)
  ) {
    return null;
  }

  const sub = host.slice(0, -(rootDomain.length + 1));
  if (
    !sub ||
    sub.includes(".") ||
    RESERVED_SUBDOMAINS.has(sub) ||
    !/^[a-z0-9][a-z0-9-]{0,60}$/.test(sub)
  ) {
    return null;
  }

  return sub;
}
