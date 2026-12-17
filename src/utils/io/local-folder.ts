// A folder the user picked (`<input webkitdirectory>`), served to the loaders as a `local://` URL
// and a `fetch` that answers from the files. Nothing is copied or stored; the `fetch` holds the files.

/** The `FileList` of an `<input webkitdirectory>`, or its files as an array. */
export type LocalFolder = FileList | readonly File[];

export type LocalFetch = (input: string, init?: RequestInit) => Promise<Response>;

export function isLocalFolder(value: unknown): value is LocalFolder {
  if (typeof FileList !== "undefined" && value instanceof FileList) return true;
  return Array.isArray(value) && typeof File !== "undefined" && value.every(file => file instanceof File);
}

export function openLocalFolder(folder: LocalFolder): { root: string; fetch: LocalFetch } {
  const files = Array.from(folder);
  if (!files.length) throw new Error("The selected folder has no files");
  const names = files.map(file => file.webkitRelativePath || file.name);
  // `webkitRelativePath` starts with the picked folder's own name.
  const top = names[0].split("/")[0];
  const prefix = names.every(name => name.startsWith(`${top}/`)) ? `${top}/` : "";
  const byPath = new Map(files.map((file, index) => [names[index].slice(prefix.length), file]));
  const root = `local://${crypto.randomUUID()}/`;

  const fetchLocal: LocalFetch = async (input, init) => {
    init?.signal?.throwIfAborted();
    const file = byPath.get(decodeURIComponent(new URL(input).pathname.slice(1)));
    if (!file) return new Response(null, { status: 404, statusText: "Not Found" });
    const headers: Record<string, string> = { "accept-ranges": "bytes", "content-length": String(file.size) };
    if (init?.method === "HEAD") return new Response(null, { status: 200, headers });
    const range = /^bytes=(\d+)-(\d*)$/.exec(new Headers(init?.headers).get("range") ?? "");
    if (!range) return new Response(file, { status: 200, headers });
    const begin = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) + 1 : file.size, file.size);
    if (begin >= end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${file.size}` } });
    return new Response(file.slice(begin, end), {
      status: 206,
      headers: { "accept-ranges": "bytes", "content-length": String(end - begin), "content-range": `bytes ${begin}-${end - 1}/${file.size}` },
    });
  };
  return { root, fetch: fetchLocal };
}
