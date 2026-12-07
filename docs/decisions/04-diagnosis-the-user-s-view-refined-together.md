# §4. Diagnosis (the user's view, refined together)

- **The user's insight:** chatbots feel 80% ready because of behavioural understanding of the user. Memory across chats, plus corrections inside the conversation ("too formal", "cut that intro"), shapes style, tone and intent.
- **Refinement:**
  - The API isn't the difference. Every tool sends context to a model through an API.
  - The difference is *which* context is sent, and whether it **grows from the user's behaviour**.
  - Chatbot memory is also shallow: it stores facts, not style. It also leaks across topics.
- **Combined root cause:** generic output = (1) no specific material from the author, plus (2) no accumulated understanding of the writer.
- **Our advantage:** a dedicated tool sees signals chatbots never get, such as the final published text and which options the user rejected.
