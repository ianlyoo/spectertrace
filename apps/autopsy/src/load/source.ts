// What a load starts from. Plain data; the loader reads it.
export type LoadSource = { readonly kind: 'file'; readonly file: File } | { readonly kind: 'sample'; readonly id: string };
