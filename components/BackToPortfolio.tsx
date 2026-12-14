"use client";
const PORTFOLIO_URL = "https://bganguly.github.io/#clickhouse";
export default function BackToPortfolio() {
  function handleBack(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.location.href = PORTFOLIO_URL;
        window.close();
        return;
      }
    } catch (_) {}
    window.location.href = PORTFOLIO_URL;
  }
  return (
    <a
      href={PORTFOLIO_URL}
      onClick={handleBack}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        fontSize: "0.875rem",
        color: "#a1a1aa",
        textDecoration: "none",
        transition: "color 0.15s",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.color = "#fff")}
      onMouseLeave={(e) => (e.currentTarget.style.color = "#a1a1aa")}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M19 12H5M5 12l7-7M5 12l7 7" />
      </svg>
      <span className="hidden sm:inline">Portfolio</span>
    </a>
  );
}
