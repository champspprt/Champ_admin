import Image, { type ImageProps } from 'next/image'

// The admin checks the session and current product status on every request.
// Next's optimizer would omit the cookie and cache a previously available image.
export default function CatalogImage(props: ImageProps) {
  const protectedPhoto = typeof props.src === 'string' &&
    /^https?:\/\/[^/]+\/api\/catalog-media\/[a-f0-9-]{36}\.webp$/.test(props.src)
  return <Image {...props} alt={props.alt} unoptimized={protectedPhoto || props.unoptimized} />
}
