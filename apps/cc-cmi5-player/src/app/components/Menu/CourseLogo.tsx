/** The logo of the course, in the height of the header. */
export default function CourseLogo({ path }: { path: string }) {
  return (
    <img
      alt="Course or Logo"
      src={path}
      style={{
        display: 'block',
        height: '32px',
        maxWidth: '100%',
        objectFit: 'contain',
        objectPosition: 'left',
      }}
    />
  );
}
