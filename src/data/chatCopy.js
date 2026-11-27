// Edit only the three values below to change the processing text shown in the chat.
// This is frontend copy; changing it does not require rebuilding the API.
export const CHAT_PROCESSING_TEXT = {
  followup: "Hang on. Thinking through your follow-up…",
  search: "Looking through my notes on the sermons…",
  answer: "Looking through my notes on the sermons…",
};

// Choose "search" (search.gif) or "answer" (answer.gif) for each matching stage above.
export const CHAT_PROCESSING_ANIMATIONS = {
  followup: "answer",
  search: "search",
  answer: "search",
};
