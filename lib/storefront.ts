// Used only for links opened by the admin. All data goes directly to Supabase.
export const storefront = (process.env.NEXT_PUBLIC_STOREFRONT_URL || 'https://acs.ziteo.in').replace(/\/+$/, '')
