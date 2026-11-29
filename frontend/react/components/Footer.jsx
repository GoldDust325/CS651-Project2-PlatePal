export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="container d-flex flex-wrap justify-content-between gap-2">
        <span>PlatePal</span>
        <span>
          Your companion at the table.
          <a href="./privacy.html" className="ms-2">
            Privacy Policy
          </a>
        </span>
      </div>
    </footer>
  );
}