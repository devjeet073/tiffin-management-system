export function AmbientBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden print:hidden"
    >
      <div
        className="ambient-orb absolute -top-24 -left-20 w-80 h-80 rounded-full blur-3xl opacity-55"
        style={{
          background: 'radial-gradient(circle, rgba(95,148,99,0.52) 0%, rgba(167,208,170,0) 72%)',
        }}
      />
      <div
        className="ambient-orb absolute top-1/3 -right-24 w-96 h-96 rounded-full blur-3xl opacity-50"
        style={{
          animationDelay: '-5s',
          background: 'radial-gradient(circle, rgba(132,184,136,0.48) 0%, rgba(215,235,217,0) 72%)',
        }}
      />
      <div
        className="ambient-orb absolute -bottom-24 left-1/4 w-80 h-80 rounded-full blur-3xl opacity-45"
        style={{
          animationDelay: '-9s',
          background: 'radial-gradient(circle, rgba(72,118,76,0.36) 0%, rgba(215,235,217,0) 72%)',
        }}
      />
    </div>
  );
}
