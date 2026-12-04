import { mkdir, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type FolderState = "missing" | "empty" | "filled" | "file";

export async function folderState(directory: string): Promise<FolderState> {
  let info;
  try {
    info = await stat(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return "missing";
    }
    throw error;
  }
  if (!info.isDirectory()) {
    return "file";
  }
  return (await readdir(directory)).length === 0 ? "empty" : "filled";
}

export async function describeFolder(directory: string, sample = 4): Promise<{ count: number; sample: string[] }> {
  const names = (await readdir(directory)).sort();
  return { count: names.length, sample: names.slice(0, sample) };
}

/** Removes everything inside a folder and keeps the folder itself. Refuses a filesystem root or the home folder. */
export async function clearFolder(directory: string): Promise<void> {
  const target = path.resolve(directory);
  if (target === path.parse(target).root || target === path.resolve(os.homedir())) {
    throw new Error(`Refusing to empty ${target}.`);
  }
  for (const name of await readdir(target)) {
    await rm(path.join(target, name), { recursive: true, force: true });
  }
}

/** Makes sure the folder exists and is empty. Returns whether it already existed. */
export async function prepareEmptyFolder(directory: string): Promise<{ reused: boolean }> {
  const state = await folderState(directory);
  if (state === "file") {
    throw new Error(`${directory} is a file, not a folder.`);
  }
  if (state === "filled") {
    throw new Error(`The folder ${directory} is not empty.`);
  }
  if (state === "missing") {
    await mkdir(directory);
    return { reused: false };
  }
  return { reused: true };
}
