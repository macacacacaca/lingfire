// Moving pictures with transparency. Each loop is one AVIF file, in which a picture only holds what is different from the
// one before. The decoder is part of Chromium, needs no graphics card, and works beside the page.

// The page may not read files, so the main process gives it the bytes. Only a test page without the app reads them by itself.
async function bytesOf(name) {
  if (globalThis.app) return app.loop?.(name);
  for (const folder of ['game/art', 'game/stones', 'fire']) {
    const answer = await fetch(new URL(`./${folder}/${name}.avif`, import.meta.url)).catch(() => null);
    if (answer?.ok) return answer.arrayBuffer();
  }
  return null;
}

// Resolves to { count, width, height, frames }, the frames as ImageBitmaps. Rejects when the file is missing or broken.
export async function loadLoop(name) {
  const data = await bytesOf(name);
  if (!data) throw new Error(`There is no loop ${name}`);
  const decoder = new ImageDecoder({ type: 'image/avif', data });
  const frames = [];
  try {
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack.frameCount;
    while (frames.length < count) {
      const { image } = await decoder.decode({ frameIndex: frames.length });
      try {
        frames.push(await createImageBitmap(image));
      } finally {
        image.close();
      }
    }
    return { count, width: frames[0].width, height: frames[0].height, frames };
  } catch (error) {
    closeLoop({ frames });
    throw error;
  } finally {
    decoder.close();
  }
}

export const closeLoop = ({ frames }) => frames.forEach((frame) => frame.close());
