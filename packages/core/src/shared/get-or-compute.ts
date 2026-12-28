export function getOrCompute<K, V>(
    cache: { has(key: K): boolean; get(key: K): V | undefined; set(key: K, value: V): unknown },
    key: K,
    compute: () => V,
): V {
    if (cache.has(key)) return cache.get(key) as V;

    const value = compute();
    cache.set(key, value);
    return value;
}
