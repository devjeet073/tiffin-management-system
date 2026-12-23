export function AmbientBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden print:hidden"
    >
      <div
        className="ambient-orb absolute -top-24 -left-20 w-80 h-80 rounded-full blur-3xl opacity-55"
        style={{
          background: 'radial-gradient(circle, rgba(59,130,246,0.46) 0%, rgba(147,197,253,0) 72%)',
        }}
      />
      <div
        className="ambient-orb absolute top-1/3 -right-24 w-96 h-96 rounded-full blur-3xl opacity-50"
        style={{
          animationDelay: '-5s',
          background: 'radial-gradient(circle, rgba(96,165,250,0.44) 0%, rgba(191,219,254,0) 72%)',
        }}
      />
      <div
        className="ambient-orb absolute -bottom-24 left-1/4 w-80 h-80 rounded-full blur-3xl opacity-45"
        style={{
          animationDelay: '-9s',
          background: 'radial-gradient(circle, rgba(37,99,235,0.34) 0%, rgba(191,219,254,0) 72%)',
        }}
      />
    </div>
  );
}
