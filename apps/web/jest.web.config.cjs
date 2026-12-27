const baseConfig = require('./jest.a11y.config.cjs');

module.exports = {
  ...baseConfig,
  testMatch: [
    '<rootDir>/tests/{root-layout-metadata,admin-operations-tabs,admin-operations-health-trend,pilot-health-panel,admin-overview,admin-overview-api,api-proxy-device-cookie,api-proxy-security,customer-registration-review-dialog,a11y,api-proxy-protection,admin-financial-units,admin-device-management,admin-branch-management,app-shell,cashier-lookup,combobox,customer-registration-flow,customer-whatsapp-consent-panel,customer-workspace,draft-persistence,global-shell-search,login-form,money,offline-earn-queue,offline-queue,report-errors,password-recovery-form,reports-workspace,supervisor-operational-reports,supervisor-report-metrics,fraud-flags-panel,session-bootstrap,shell-navigation,approvals-panel,device-management,supervisor-card-management,supervisor-customer-table-profile,supervisor-customer-workflows,admin-transactions-dashboard,supervisor-transactions-dashboard,transaction-dashboard,transaction-forms,transaction-workspace,supervisor-overview,help-guides}.spec.ts?(x)',
  ],
  testPathIgnorePatterns: ['/node_modules/'],
  moduleNameMapper: {
    ...baseConfig.moduleNameMapper,
    '^.+\\.module\\.css$': '<rootDir>/tests/mocks/css-module.cjs',
  },
};
