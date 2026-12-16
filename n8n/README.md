# Connect Saxe to n8n

When a teacher presses **Approve & Save Mark**, Saxe sends the result to n8n. n8n then:

1. Adds the result to a class register in Google Sheets. Approving the same paper again updates its row.
2. Checks whether the student is below the exam's pass mark. If not, it stops here.
3. Asks Gemini to draft a short message to the parent.
4. Emails the draft to the teacher with **Send it** and **Don't send** buttons, and waits up to 3 days.
5. Sends the message only if the teacher presses **Send it**.

Saxe works as normal if n8n is not set up or is down. The marks are always saved in Saxe first.

## Set it up

You need an n8n account (cloud or self-hosted), a Google account, and a Gemini API key. If Saxe runs on Render, n8n must be reachable from the internet, so n8n on your own computer only works with Saxe on that same computer.

**1. Make the class register.** In Google Sheets, create a spreadsheet and import [`class-register.csv`](class-register.csv) (File → Import). It contains only the column headings. Keep their names as they are.

**2. Import the workflow.** In n8n, create a new workflow, open its menu, choose **Import from File**, and pick [`saxe-approved-paper.json`](saxe-approved-paper.json).

**3. Fill in the steps:**

| Step | What to set |
|---|---|
| Paper approved in Saxe | Create a **Header Auth** credential. Name: `X-Saxe-Key`. Value: a long random secret that you make up. |
| Settings | `teacherName`: the name that signs the message. `teacherEmail`: your email. `parentEmail`: a test inbox **you own**. `registerUrl`: your spreadsheet's link. `registerTab`: the name of its tab, such as `Sheet1`. |
| Add to class register | Connect Google Sheets. |
| Gemini | Add your Gemini API key. |
| Ask the teacher, Send to parent | Connect Gmail. |

**4. Switch the workflow on** (Publish), then open the first step and copy its **Production URL**. The Test URL only works while you are testing in the editor.

**5. Tell Saxe.** Add both of these to Render (Environment), or to `.env` on your computer, and restart Saxe:

```
N8N_WEBHOOK_URL=<the Production URL>
N8N_WEBHOOK_SECRET=<the same secret as in step 3>
```

Keep the secret out of the code, screenshots and the demo video.

**6. Try it.** Open `/api/health` on your Saxe site: `hasFollowUp` should be `true`. Then approve a sample paper. Teacher Review shows **Sent to the class register**, and a new row appears in your sheet.

## If it does not work

| Saxe says | Check |
|---|---|
| n8n has no active workflow at this address | The workflow is switched on, and you copied the Production URL, not the Test URL. |
| n8n refused the secret key | The header is named `X-Saxe-Key`, and the secret is the same in both places. |
| Could not reach n8n | n8n is running and reachable from where Saxe runs. |
| Nothing at all | Both variables are set and Saxe was restarted. |

"Sent to the class register" means n8n accepted the paper. If no row appears, open **Executions** in n8n to see which step failed.

## Privacy

- **Sent to n8n:** student name and ID, exam, class, marks, topics and feedback. Saxe never sends the photo, the guardian's phone number or the transcribed answers.
- n8n, Google Sheets, Gmail and Gemini then hold or process that data. Get the school's permission before using real students.
- Every message goes to the one `parentEmail` in Settings. For real use, replace it with a lookup of each student's own contact.
- Saxe has no login yet, so anyone who can open your site can approve a paper and trigger this workflow, up to 120 papers an hour. Use made-up students, and switch the workflow off when you are not demonstrating it.
