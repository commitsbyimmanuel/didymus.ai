export default function ChurchChatLink({ church }) {
  const icon = (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7 4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-6l-6 4v-4.54A4 4 0 0 1 3 14V8a4 4 0 0 1 4-4Z"
        stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"
      />
      <path d="M8 11h.01M12 11h.01M16 11h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );

  if (!church.chatEnabled) {
    return (
      <span className="church-chat-link" role="link" aria-disabled="true" aria-label="Chat coming soon">
        {icon}
        <span className="chat-tooltip" role="tooltip">Chat coming soon</span>
      </span>
    );
  }

  return (
    <a className="church-chat-link" href={`/${church.id}/chat`} aria-label={`Chat about ${church.name}`}>
      {icon}
    </a>
  );
}
