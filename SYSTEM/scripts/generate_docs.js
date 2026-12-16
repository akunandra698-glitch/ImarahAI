const fs = require('fs');
const path = require('path');

const baseDir = path.join(__dirname, 'FINAL_PROJECT_DOCUMENTATION');

const structure = {
  '01_PROJECT_OVERVIEW': ['PROJECT_OVERVIEW.md', 'PROJECT_OBJECTIVES.md', 'PROJECT_SCOPE.md', 'PROJECT_WORKFLOW.md'],
  '02_REQUIREMENTS': ['FUNCTIONAL_REQUIREMENTS.md', 'NON_FUNCTIONAL_REQUIREMENTS.md', 'USER_ROLES.md', 'REQUIREMENTS_TRACEABILITY.md'],
  '03_ARCHITECTURE': ['SYSTEM_ARCHITECTURE.md', 'ARCHITECTURE_DECISIONS.md', 'DATA_FLOW.md', 'COMPONENT_STRUCTURE.md'],
  '04_DESIGN_UI_UX': ['DESIGN_SYSTEM.md', 'UI_UX_OVERVIEW.md', 'USER_FLOWS.md'],
  '05_DATABASE': ['DATABASE_OVERVIEW.md', 'DATABASE_SCHEMA.md', 'ENTITY_RELATIONSHIPS.md', 'DATABASE_MIGRATIONS.md'],
  '06_AI_DOCUMENTATION': ['AI_OVERVIEW.md', 'AI_WORKFLOW.md', 'AI_INPUT_OUTPUT.md', 'AI_SECURITY.md', 'AI_LIMITATIONS.md', 'AI_MODEL_INFORMATION.md'],
  '07_GIS_AND_SMART_ROUTING': ['GIS_OVERVIEW.md', 'LOCATION_WORKFLOW.md', 'MAP_FEATURES.md', 'SMART_ROUTING.md', 'ADMINISTRATIVE_BOUNDARIES.md'],
  '08_INCIDENT_INTELLIGENCE': ['INCIDENT_OVERVIEW.md', 'REPORT_VS_INCIDENT.md', 'INCIDENT_CLUSTERING.md', 'EVIDENCE_FUSION.md', 'AI_TRIAGE.md', 'SMART_QUEUE.md', 'INCIDENT_ESCALATION.md', 'MERGE_SPLIT_WORKFLOW.md'],
  '09_SECURITY': ['SECURITY_OVERVIEW.md', 'AUTHENTICATION.md', 'AUTHORIZATION_RBAC.md', 'JURISDICTION_ACCESS_CONTROL.md', 'FILE_UPLOAD_SECURITY.md', 'API_SECURITY.md', 'AI_SECURITY.md', 'DATA_PROTECTION.md', 'AUDIT_LOGGING.md', 'SECURITY_TEST_RESULTS.md'],
  '10_TESTING': ['TESTING_OVERVIEW.md', 'TEST_PLAN.md', 'TEST_CASES.md', 'TEST_EXECUTION.md', 'TEST_RESULTS.md', 'UNIT_TESTS.md', 'INTEGRATION_TESTS.md', 'API_TESTS.md', 'E2E_TESTS.md', 'SECURITY_TESTS.md', 'ACCESSIBILITY_TESTS.md', 'PERFORMANCE_TESTS.md', 'REGRESSION_TESTS.md', 'TEST_ENVIRONMENT.md'],
  '11_BUGS_AND_FIXES': ['BUG_REPORT.md', 'BUG_SUMMARY.md', 'FIX_HISTORY.md'],
  '12_UAT': ['UAT_PLAN.md', 'UAT_TEST_CASES.md', 'UAT_RESULTS.md'],
  '13_DEMO': ['DEMO_OVERVIEW.md', 'DEMO_SETUP.md', 'DEMO_SCRIPT_5_MINUTES.md', 'DEMO_SCRIPT_10_MINUTES.md', 'DEMO_SCRIPT_15_MINUTES.md', 'DEMO_DATA.md', 'DEMO_ACCOUNTS.md', 'DEMO_RESET.md', 'DEMO_HEALTH_CHECK.md', 'DEMO_FALLBACK.md'],
  '14_USER_GUIDES': ['CITIZEN_GUIDE.md', 'GOVERNMENT_GUIDE.md', 'ADMIN_GUIDE.md'],
  '15_DEVELOPER_GUIDES': ['DEVELOPMENT_SETUP.md', 'PROJECT_STRUCTURE.md', 'DEVELOPMENT_WORKFLOW.md', 'DEBUGGING_GUIDE.md', 'TROUBLESHOOTING.md'],
  '16_API_DOCUMENTATION': ['API_OVERVIEW.md', 'AUTH_API.md', 'REPORT_API.md', 'INCIDENT_API.md', 'AI_API.md', 'GIS_API.md', 'ROUTING_API.md', 'ADMIN_API.md'],
  '17_CONFIGURATION': ['ENVIRONMENT_VARIABLES.md', 'CONFIGURATION_GUIDE.md', 'DEMO_CONFIGURATION.md', 'SECURITY_CONFIGURATION.md'],
  '18_LIMITATIONS': ['CURRENT_LIMITATIONS.md', 'TECHNICAL_LIMITATIONS.md', 'AI_LIMITATIONS.md', 'DATA_LIMITATIONS.md', 'FUTURE_DEVELOPMENT.md'],
  '19_PRESENTATION': ['PRESENTATION_OUTLINE.md', 'PRESENTATION_STORYLINE.md', 'DEMO_PRESENTATION_FLOW.md', 'PRESENTATION_QA.md', 'KEY_POINTS.md'],
  '20_FINAL_REPORT': ['FINAL_ACADEMIC_STATUS.md', 'FINAL_CHECKLIST.md', 'FEATURE_STATUS.md', 'TEST_SUMMARY.md', 'SECURITY_SUMMARY.md', 'DOCUMENTATION_INDEX.md', 'KNOWN_ISSUES.md']
};

if (!fs.existsSync(baseDir)) {
  fs.mkdirSync(baseDir);
}

for (const [folder, files] of Object.entries(structure)) {
  const folderPath = path.join(baseDir, folder);
  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath);
  }
  
  for (const file of files) {
    const filePath = path.join(folderPath, file);
    if (!fs.existsSync(filePath)) {
      const title = file.replace('.md', '').replace(/_/g, ' ');
      let content = `# ${title}\n\n`;
      content += `This document contains information regarding ${title.toLowerCase()}.\n\n`;
      content += `*Note: Please refer to the existing /docs/ folder in the project root if actual data is available there.*`;
      fs.writeFileSync(filePath, content);
    }
  }
}

console.log('✅ Directory structure and files generated successfully!');
