export type MediaType = 'image' | 'video' | 'html';

// https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Image_types
const IMAGE_EXTENSIONS = [
  '.jpg', 'jpeg', '.jfif', '.pjpeg', '.pjp',
  '.png', '.apng',
  '.avif',
  '.gif',
  '.svg',
  '.webp',
];

const VIDEO_EXTENSIONS = [
  '.mp4',
  '.webm',
  '.ogg',
];

export function getPreliminaryMediaType(url: string): MediaType | undefined {
  // Resolve inline data: URIs on the client so they never reach the /media-type server endpoint
  // (its SSRF guard only allows http(s)). The media type is read from the URI's declared MIME type,
  // which is trusted over any trailing file extension in the payload (matches upstream ordering,
  // so e.g. `data:text/html,...x.png` is classified as html, not image).
  if (url.startsWith('data:image')) {
    return 'image';
  }

  if (url.startsWith('data:video')) {
    return 'video';
  }

  if (url.startsWith('data:text/html')) {
    return 'html';
  }

  if (IMAGE_EXTENSIONS.some((ext) => url.endsWith(ext))) {
    return 'image';
  }

  if (VIDEO_EXTENSIONS.some((ext) => url.endsWith(ext))) {
    return 'video';
  }
}

export const mediaStyleProps = {
  transitionProperty: 'transform',
  transitionDuration: 'normal',
  transitionTimingFunction: 'ease',
  cursor: 'pointer',
  _hover: {
    base: {},
    lg: {
      transform: 'scale(1.2)',
    },
  },
};

export const videoPlayProps = {
  disablePictureInPicture: true,
  loop: true,
  muted: true,
  playsInline: true,
};
