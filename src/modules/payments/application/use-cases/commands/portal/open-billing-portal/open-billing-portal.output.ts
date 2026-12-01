/** The portal URL, or why it cannot be opened. */
export type OpenBillingPortalOutput =
  { readonly status: 'ready'; readonly url: string } | { readonly status: 'customer-missing' };
