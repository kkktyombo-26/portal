const express = require('express');
const cors = require('cors');
const http = require('http');
require('dotenv').config();

const { initSocket } = require('./socket');

const authRoutes          = require('./routes/auth');
const userRoutes          = require('./routes/users');
const dashboardRoutes     = require('./routes/dashboard');
const phoneLoginRoutes = require('./routes/phoneLogin'); 
const announcementRoutes  = require('./routes/announcements');
const emailRoutes         = require('./routes/email-routes');
const groupRoutes         = require('./routes/groups');
const eventRoutes         = require('./routes/events');
const formTemplatesRouter = require('./routes/formTemplates');
const youtubeRoutes       = require('./routes/youtube');
const waRoutes            = require('./routes/whatsapp');
const siteContentRoutes   = require('./routes/siteContent');
const pledgeRoutes = require('./routes/pledgeRoutes');
const ministriesRouter    = require('./routes/ministries');
const committeesRouter    = require('./routes/committee');
const errorHandler        = require('./middleware/errorHandler');
const meetingRoutes = require('./routes/meetingsRoutes');
const projectsRoutes = require('./routes/project-routes');

const verifications = require('./routes/verifications');

const r2Routes = require('./routes/r2-routes');

const app    = express();
const server = http.createServer(app);
const PORT   = process.env.PORT || 4000;

initSocket(server);

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:3000', credentials: true }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

app.get('/api/health', (req, res) => res.json({ success: true, message: 'Church Portal API running' }));
app.use('/api/auth',           authRoutes);
app.use('/api/users',          userRoutes);
app.use('/api/announcements',  announcementRoutes);
app.use('/api/groups',         groupRoutes);
app.use('/api/events',         eventRoutes);
app.use('/api/form-templates', formTemplatesRouter);
app.use('/emails',             emailRoutes);
app.use('/api/whatsapp',       waRoutes);
app.use('/api/youtube',        youtubeRoutes);
app.use('/api/youtube/upload', require('./routes/upload'));
app.use('/api/uploaded-forms', require('./routes/uploadedForms'));
app.use('/api/site-content',   siteContentRoutes);
app.use('/api/ministries',     ministriesRouter);
app.use('/api/committees',     committeesRouter);
app.use('/api/r2', r2Routes);
app.use('/api/pledges', pledgeRoutes);
app.use('/api/auth', phoneLoginRoutes); 
app.use('/api/meetings', meetingRoutes);
app.use('/api/projects',projectsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/verifications', verifications);


app.get("/webhook", (req, res) => {
  if (req.query["hub.verify_token"] === process.env.WEBHOOK_VERIFY_TOKEN)
    return res.send(req.query["hub.challenge"]);
  res.sendStatus(403);
});

app.post("/webhook", express.json(), (req, res) => {
  const statuses = req.body.entry?.[0]?.changes?.[0]?.value?.statuses;
  if (statuses) console.log(JSON.stringify(statuses, null, 2));
  res.sendStatus(200);
});

app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found' }));
app.use(errorHandler);

server.listen(PORT, () =>
  console.log(`✅ Church Portal API running on http://localhost:${PORT}`)
);