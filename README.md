# Lesson Studio

Upload a textbook by grade and subject and use its passages to generate study notes, worksheets, quizzes, flashcards, lesson plans, comparison charts, question papers, and mind maps. Uploads can be a text PDF, scanned PDF, JPG or PNG page image, or UTF-8 text file. Drafts cite the book and page or passage used for each section. Quizzes can be scored in the browser, and generated study notes can be translated into Tamil.

## Run locally

1. Start Docker Desktop or another Docker Engine with Compose.
2. Copy `.env.example` to `.env` and configure the AI provider below.
3. Run `docker compose up --build` and open [Lesson Studio](http://localhost:3000). The [FastAPI reference](http://localhost:8000/docs) is also available.

The database volume keeps original textbook files, extracted passages, and embeddings between restarts. Scanned books are read in the background using local Tesseract with English and Tamil language packs. The Book Library shows when a scan is ready or needs a clearer file. Select **View** beside a book to open its original file or read the indexed passages in order. Drafts stay in the current browser view and can be copied or printed.

### Set up the demo on a MacBook

1. Install Git and [Docker Desktop for Mac](https://docs.docker.com/desktop/setup/install/mac-install/) for your Mac's chip. Start Docker Desktop. Compose supplies Node.js, Python, PostgreSQL, and Tesseract through the containers.
2. With a GitHub account that can access the repository, clone it or run `git pull --ff-only origin main` from your existing copy on `main`.
3. On a fresh clone, run `cp .env.example .env`. Keep `DEMO_ACCOUNTS_ENABLED=true`. For OpenAI, add your API key to `.env` and keep internet access for AI requests. For local AI, follow the Ollama setup below and download both models ahead of time.
4. While online, run `docker compose up --build -d`. To prepare voice recognition, run `docker compose exec api python -c 'from app.speech import load_model; load_model()'`. Compose builds the Piper voice into the API image and stores the downloaded Whisper model in a volume.
5. Open [Lesson Studio](http://localhost:3000) in Chrome. The Mac has its own database. In **Teacher demo**, upload the Evolution chapter under **Science** and the new dynasties chapter under **Social studies**. Wait for indexing and enable **Tutor access** for **Grade 7 · Classroom A** on each textbook.
6. Open **Student demo**, allow microphone access, and keep the tab active. In the Study Coach, select the matching textbook and try **Hey Coach, show me evolution in a simulation** and **Hey Coach, show me how new dynasties rose to power in a simulation**. The same requests work as typed questions in **AI Personal Tutor**.

### AI providers

- **Ollama** runs embeddings and generation on your machine. Start Ollama, run `ollama pull qwen3-embedding:0.6b` and `ollama pull qwen3.5:4b`, and set `AI_PROVIDER=ollama` in `.env`. Docker Desktop connects to the host using `http://host.docker.internal:11434` by default. Set `OLLAMA_URL` if the API container should reach a different address.
- **OpenAI** uses `AI_PROVIDER=openai` and `OPENAI_API_KEY`. The app sends extracted passage text to OpenAI for embeddings and sends retrieved passages and the topic for draft generation.

The library shows books indexed with the selected embedding model. If you switch providers, upload a book under the new provider to index it there.

## Try the client demo

1. On the sign-in screen, choose **Teacher demo**. In **Content studio**, select **Science**. If **Grade 7** is available, select it and choose the School Science Reader under **Auto**. You can also use **Manual upload** to add [photosynthesis.txt](examples/photosynthesis.txt) for **Grade 7**.
2. Enter `How photosynthesis works`. Generate a **Quiz**, answer each question, and select **Check answers** for a score.
3. Generate **Study notes** for the same topic and select **Translate to Tamil**. Use **Show original** to switch back while keeping the textbook references.
4. Select **Comparison chart** and enter `Photosynthesis vs. cellular respiration`. Open a source link to see the excerpt used for that row.

The grade picker lists grades with a ready textbook for the selected subject. If the subject has no ready textbooks with a grade, choose **Manual upload** and set the grade in the upload form. For an existing textbook with no grade, open **Book library** and select **Set grade** to use its existing passages.

### Assessment difficulty and mind maps

In **Content studio**, choose **Quiz** or **Question paper** and set **Difficulty**. **Easy** focuses on recall, **Medium** on understanding and simple application, and **Hard** on multi-step reasoning. The selected grade applies to all three levels.

**Question paper** generates a 20-mark paper with multiple-choice, short-answer, and extended-answer sections. Keep **Answer key and marking guidance** closed when printing the student copy. Open it before printing a teacher copy.

Select **Mind map** to generate a central concept, branches, and subtopics from the textbook. Click the central concept to reveal the branches, then click a branch to see its subtopics. One branch is open at a time. Selecting any node generates an explanation with source passages below the diagram. To share the map, choose a classroom and select **Publish mind map**. Students in that class can select **Open mind map** in **My classroom** and explore the map the same way.

Select **Concept map** to generate a diagram with labeled arrows between concepts. Select a node to highlight its connections, and use **Relationships and sources** to review the supporting textbook passages.

### Teacher and student demo

With `DEMO_ACCOUNTS_ENABLED=true` in `.env`, the sign-in page provides **Teacher demo** and **Student demo** buttons for **Grade 7 · Classroom A**.

1. As the teacher, generate a quiz and select **Publish quiz**.
2. Sign out, select **Student demo**, and open the assignment. Complete it to see your score and the source-backed review. **Practice my mistakes** lets you retry the missed questions without changing the submitted score.
3. Sign back in as the teacher, open **Classroom**, and select **Results** to see the student's score and which questions were missed.

Quiz publication and attempts persist in PostgreSQL. Each student account gets one scored submission per assignment. The demo accounts are for a local workspace and are disabled when `DEMO_ACCOUNTS_ENABLED` is off.

Students earn 10 XP per submitted quiz plus 5 XP per correct answer. Their dashboard shows the next level and achievements for a first submission, a perfect score, and three completed quizzes. Practice retries do not change scored attempts or XP.

### Student personal tutor

As a teacher, open **Book library**, select **Tutor access** on a textbook, and enable the classroom. As a student, open **AI Personal Tutor** and select the shared textbook. Choose **English**, **தமிழ்**, or **Tamil + English → English**, then type or record a question. In mixed mode, the recording becomes an editable English transcript and the tutor answers in English. The tutor can explain a concept, give a hint, or check your work using the classroom grade and textbook citations. Removing access blocks new tutor requests for that book.

From the student Study Coach, choose **Enable voice** and allow microphone access. Say **Hey Coach**, then ask an English question. The coach’s audio meter reacts while it listens. It answers from a shared textbook and speaks in a measured English voice while its mouth follows the audio. While enabled, Lesson Studio checks short speech clips on its server for the wake phrase. The browser keeps a fraction of a second before speech is detected to preserve quiet syllables and the coach prompts you to retry if the phrase is missed. During the wake check, the browser buffers the next phrase and sends it for transcription if the wake phrase matches. Select **Turn off voice** to release the microphone. Leaving the tab also switches voice mode off.

Docker includes the [Piper John voice](https://huggingface.co/rhasspy/piper-voices/blob/b955d4c0b44d917ff51af8cd5710545f874ccc54/en/en_US/john/medium/MODEL_CARD) for both coach replies and Simulation World. It generates audio locally. For a native backend, run `python -m piper_tts.download_voices en_US-john-medium` and set `COACH_VOICE_MODEL` to the full path of the `.onnx` file. Keep the matching `.onnx.json` beside it. The app can fall back to an installed English browser voice if Piper is unavailable.

Say **Hey Coach, show me how new dynasties rose to power in a simulation** with a history textbook shared, or ask **show that in a simulation** after a textbook answer. The full-screen studio builds a scene around the topic, and the robot moves to each exhibit and demonstrates it while narrating. Select an exhibit to replay its motion, choose a numbered stage, or open **Sources** to check the textbook. Type a follow-up question in the studio to build a new scene from the same book. You can also type a simulation request in **AI Personal Tutor** and choose **Play explanation**.

For supported history questions, the studio labels the people, kingdoms, and places in the textbook passage. A power transfer moves the control marker to the incoming ruler as narration starts. The board also depicts subordination, founding, expansion, contests, and titles or rituals when the passage supports them. Open **Sources** to see the excerpt behind an event. The board uses labeled diagrams to show political relationships.

With an indexed textbook that covers Evolution selected, ask **Show me evolution in a simulation**. The peppered moth scene compares camouflage on pale and dark bark, and the finch scene illustrates adaptive radiation through different beak shapes. Ask about **peppered moths** or **Darwin’s finches** for that example on its own. **Sources** links each scene to the passages in the selected textbook.

### Voice tutor demo

Open **Voice tutor**, select **Science → School Science Reader**, then select **Record question** and allow microphone access. Ask **Why do plants need sunlight?** Select **Stop recording**, review the editable transcript, and choose **Ask tutor**. Ask **Can you explain that more simply?** in the same conversation to try a follow-up.

Recording uses multilingual Whisper Small locally. The teacher voice tutor uses English. The student tutor accepts English, Tamil, and mixed Tamil–English speech. Docker keeps the model cache between restarts. Read-aloud requires a local browser voice for the answer language. Students can edit the transcript before submitting, and the app also accepts typed questions. Recording and conversation history are temporary and are not saved as part of the book library.

## How retrieval works

Next.js forwards requests to FastAPI. The backend extracts selectable PDF text directly and runs OCR on scanned pages. It splits the text into overlapping passages and embeds each passage. It saves the book, passage text, page numbers, and vectors in one database transaction. For generation, it searches PostgreSQL with pgvector cosine distance, filtered by subject and optionally by book. It gives the AI model up to eight matching passages and verifies the returned citation IDs.

This is a single-workspace local POC. Uploads support up to 20 MB, 400 PDF pages, and 1,000 passages per book. Upload a multi-page image book as one PDF, or upload a single page as JPG or PNG. OCR is intended for clear printed English and Tamil text. Use the local demo with material you can share with the configured AI provider.

If a book exceeds the file-size limit, compress the PDF and check that scanned text stays legible. If it exceeds the page or passage limit, split it by chapter and upload each chapter as its own book under the same subject. Give each upload a clear title. Page citations are numbered from the start of each uploaded PDF.

## Native development

Run `docker compose up -d db`. From the repository root, create a Python 3.12 virtual environment and install `backend/requirements.txt`. Start the API from the root with `python -m uvicorn app.main:app --app-dir backend --reload`. For scanned uploads in native development, install Tesseract plus its `eng` and `tam` packs, and set `TESSERACT_CMD` if the executable is outside your PATH. In `frontend`, run `npm ci` and `npm run dev` using Node.js 22. Override `DATABASE_URL` or `BACKEND_URL` in the respective process environment if using different ports.
