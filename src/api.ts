export async function request<T>(path: string, data?: object): Promise<T> {
  const response = await fetch(
    path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const value = await response.json();
  if (!response.ok)
    throw new Error(value.error || "Unable to complete request.");
  return value as T;
}
