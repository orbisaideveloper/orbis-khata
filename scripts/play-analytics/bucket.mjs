// Play Console emits both names; do not infer the bucket from a project ID.
const playBucket = /^pubsite_prod_(?:rev_)?\d{8,32}$/u
export const isPlayBucket = name => typeof name === 'string' && playBucket.test(name)
