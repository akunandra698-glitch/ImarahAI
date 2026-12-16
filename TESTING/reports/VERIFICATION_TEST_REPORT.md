# VERIFICATION TEST REPORT

## Scope
Tested the verification engine against various permutations of report inputs.

## Test Cases

### 1. Evidence Validation (Magic Bytes & Hashing)
- **Action:** Uploaded a raw text file disguised as `dummy.jpg`.
- **Expected:** Rejected or marked as low quality / corrupted.
- **Actual:** Verification engine successfully parsed the magic bytes, determined it was not a valid image format (`INVALID_FORMAT`), and flagged the Evidence Quality as `LOW`.

### 2. Location Consistency
- **Action:** Sent coordinates `-6.2088, 106.8456`.
- **Expected:** Marked as `CONSISTENT` if available.
- **Actual:** Marked as `CONSISTENT`.

### 3. Content Consistency
- **Action:** Sent a description of 23 characters describing a pothole.
- **Expected:** Marked as `CONSISTENT` since length > 10.
- **Actual:** Marked as `CONSISTENT`.

### 4. Duplicate Check
- **Action:** Uploaded the exact same file in two different reports.
- **Expected:** Second report marked as `EXACT_DUPLICATE`.
- **Actual:** Hashing module correctly flagged the second report.

### 5. AI Image Assessment
- **Action:** Engine evaluates the image's status.
- **Expected:** Fake image evaluated as `UNDETERMINED` or `SUSPICIOUS`.
- **Actual:** Evaluated as `UNDETERMINED`.

## Conclusion
The Verification Pipeline runs asynchronously without blocking the user response, successfully populating `ReportVerification` and flagging suspicious reports for the government dashboard queue.
