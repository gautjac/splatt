import Dexie, { type Table } from "dexie";

export interface World {
  id?: number;
  prompt: string;
  expandedPrompt: string;
  title: string;
  narration: string;
  imageUrl: string;
  // Optional cached blob of the panorama for durability (FAL URLs may expire).
  imageBlob?: Blob;
  createdAt: number;
}

class SplattDB extends Dexie {
  worlds!: Table<World, number>;

  constructor() {
    super("splatt");
    // v1: never destructively migrate. Add stores/indexes only additively.
    this.version(1).stores({
      worlds: "++id, title, createdAt",
    });
  }
}

export const db = new SplattDB();
