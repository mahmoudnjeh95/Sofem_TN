import { useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { createQueryClient } from './lib/queryClient'
import { ThemeProvider } from './lib/theme'
import { Shell } from './app/Shell'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { LoginPage } from './auth/LoginPage'
import { RequireAuth } from './auth/RequireAuth'
import { allItems } from './app/nav'
import { DevisListPage } from './features/devis/DevisListPage'
import { DevisFormPage } from './features/devis/DevisFormPage'
import { DevisDetailPage } from './features/devis/DevisDetailPage'
import { ComingSoon } from './pages/ComingSoon'
import { PdfViewerHost } from './components/PdfViewer'
import { CommandesListPage } from './features/commandes/CommandesListPage'
import { CommandeDetailPage } from './features/commandes/CommandeDetailPage'
import { BLListPage } from './features/bl/BLListPage'
import { BLFormPage } from './features/bl/BLFormPage'
import { BLDetailPage } from './features/bl/BLDetailPage'
import { FacturesListPage } from './features/factures/FacturesListPage'
import { FactureFormPage } from './features/factures/FactureFormPage'
import { FactureDetailPage } from './features/factures/FactureDetailPage'
import { PricingPage } from './features/pricing/PricingPage'
import { ReceivablesPage } from './features/creances/ReceivablesPage'
import { SuppliersPage } from './features/fournisseurs/SuppliersPage'
import { BCListPage } from './features/achats/BCListPage'
import { BCFormPage } from './features/achats/BCFormPage'
import { BCDetailPage } from './features/achats/BCDetailPage'
import { BRListPage } from './features/achats/BRListPage'
import { BRDetailPage } from './features/achats/BRDetailPage'
import { MateriauxPage } from './features/stock/MateriauxPage'
import { InventoryPage } from './features/stock/InventoryPage'
import { MachinesPage } from './features/production/MachinesPage'
import { OFListPage } from './features/production/OFListPage'
import { OFDetailPage } from './features/production/OFDetailPage'
import { OFFormPage } from './features/production/OFFormPage'
import { PlanningPage } from './features/production/PlanningPage'
import { MaintenancePage } from './features/production/MaintenancePage'
import { QualityPage } from './features/production/QualityPage'
import { NonConformitiesPage } from './features/production/NonConformitiesPage'
import { OperatorsPage } from './features/production/OperatorsPage'
import { ProduitsPage } from './features/stock/ProduitsPage'
import { VariantsPage } from './features/stock/VariantsPage'
import { WarehousesPage } from './features/stock/WarehousesPage'
import { AvailabilityPage } from './features/stock/AvailabilityPage'
import { FAListPage } from './features/achats/FAListPage'
import { FAFormPage } from './features/achats/FAFormPage'
import { FADetailPage } from './features/achats/FADetailPage'
import { SupplierPaymentsPage } from './features/achats/SupplierPaymentsPage'
import { PurchaseRequestsPage } from './features/achats/PurchaseRequestsPage'
import { RFQListPage } from './features/achats/RFQListPage'
import { RFQFormPage } from './features/achats/RFQFormPage'
import { RFQDetailPage } from './features/achats/RFQDetailPage'
import { MRPPage } from './features/achats/MRPPage'
import { ClientsPage } from './features/clients/ClientsPage'
import { ReportsPage } from './features/pilotage/reports/ReportsPage'
import { ApprovalsPage } from './features/pilotage/approvals/ApprovalsPage'
import { MonitorPage } from './features/pilotage/monitor/MonitorPage'
import { DashboardPage } from './features/pilotage/dashboard/DashboardPage'
import { VatPage } from './features/finance/vat/VatPage'
import { ClosingPage } from './features/finance/closing/ClosingPage'
import { MySpacePage } from './features/pilotage/my-space/MySpacePage'
import { OperatorPage } from './features/operator/OperatorPage'
import { OperationTypesPage } from './features/admin/operation-types/OperationTypesPage'
import { SettingsPage } from './features/admin/settings/SettingsPage'
import { UsersPage } from './features/admin/users/UsersPage'
import { TreasuryPage } from './features/finance/treasury/TreasuryPage'
import { PayrollPage } from './features/finance/payroll/PayrollPage'
import { AvoirsPage } from './features/ventes/payments/AvoirsPage'
import { EncaissementsPage } from './features/ventes/payments/EncaissementsPage'
import { EcheanciersPage } from './features/ventes/payments/EcheanciersPage'
import { RetenuesPage } from './features/ventes/adjustments/RetenuesPage'
import { AbandonsPage } from './features/ventes/adjustments/AbandonsPage'
import { RemboursementsPage } from './features/ventes/adjustments/RemboursementsPage'
import { ActivityPage } from './features/pilotage/activity/ActivityPage'
import { AnalyticsPage } from './features/pilotage/analytics/AnalyticsPage'
import { ExpensesPage } from './features/finance/expenses/ExpensesPage'
import { CalendarPage } from './features/pilotage/calendar/CalendarPage'
import { AccountsPage } from './features/finance/accounts/AccountsPage'

const BUILT = new Set(['/', '/sales/quotes', '/sales/customers', '/sales/orders', '/sales/delivery', '/sales/invoices', '/sales/pricing', '/sales/receivables', '/purchasing/suppliers', '/purchasing/orders', '/purchasing/receipts', '/stock/materials', '/production/work-orders', '/production/planning', '/production/maintenance', '/production/quality', '/production/non-conformities', '/production/machines', '/production/operators', '/stock/products', '/stock/variants', '/stock/inventory', '/stock/warehouses', '/stock/availability', '/purchasing/invoices', '/purchasing/payments', '/purchasing/requests', '/purchasing/rfq', '/purchasing/mrp', '/reports', '/approvals', '/monitor', '/finance/vat', '/finance/closing', '/my-space', '/admin/operation-types', '/admin/settings', '/admin/users', '/finance/treasury', '/finance/payroll', '/sales/credit-notes', '/sales/collections', '/sales/payment-plans', '/sales/withholdings', '/sales/write-offs', '/sales/refunds', '/activity', '/analytics', '/finance/expenses', '/calendar', '/finance/accounts'])

function AuthedShell() {
  const { session, signOut } = useAuth()
  return <Shell role={(session?.role ?? '').toLowerCase()} userName={session?.prenom || session?.nom} onLogout={signOut} />
}

export default function App() {
  const [queryClient] = useState(() => createQueryClient())
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
      <AuthProvider>
      <PdfViewerHost />
      <BrowserRouter basename="/app">
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<RequireAuth />}>
          <Route path="/operator" element={<OperatorPage />} />
          <Route element={<AuthedShell />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/sales/quotes" element={<DevisListPage />} />
            <Route path="/sales/quotes/new" element={<DevisFormPage />} />
            <Route path="/sales/quotes/:id/edit" element={<DevisFormPage />} />
            <Route path="/sales/quotes/:id" element={<DevisDetailPage />} />
            <Route path="/sales/customers" element={<ClientsPage />} />
            <Route path="/sales/delivery" element={<BLListPage />} />
            <Route path="/sales/delivery/new" element={<BLFormPage />} />
            <Route path="/sales/delivery/:id/edit" element={<BLFormPage />} />
            <Route path="/sales/delivery/:id" element={<BLDetailPage />} />
            <Route path="/sales/invoices" element={<FacturesListPage />} />
            <Route path="/sales/invoices/new" element={<FactureFormPage />} />
            <Route path="/sales/invoices/:id" element={<FactureDetailPage />} />
            <Route path="/sales/pricing" element={<PricingPage />} />
            <Route path="/purchasing/suppliers" element={<SuppliersPage />} />
            <Route path="/purchasing/receipts" element={<BRListPage />} />
            <Route path="/purchasing/receipts/:id" element={<BRDetailPage />} />
            <Route path="/stock/materials" element={<MateriauxPage />} />
            <Route path="/stock/inventory" element={<InventoryPage />} />
            <Route path="/production/machines" element={<MachinesPage />} />
            <Route path="/production/work-orders" element={<OFListPage />} />
            <Route path="/production/work-orders/new" element={<OFFormPage />} />
            <Route path="/production/work-orders/:id" element={<OFDetailPage />} />
            <Route path="/production/work-orders/:id/edit" element={<OFFormPage />} />
            <Route path="/production/planning" element={<PlanningPage />} />
            <Route path="/production/maintenance" element={<MaintenancePage />} />
            <Route path="/production/quality" element={<QualityPage />} />
            <Route path="/production/non-conformities" element={<NonConformitiesPage />} />
            <Route path="/production/operators" element={<OperatorsPage />} />
            <Route path="/stock/products" element={<ProduitsPage />} />
            <Route path="/stock/variants" element={<VariantsPage />} />
            <Route path="/stock/warehouses" element={<WarehousesPage />} />
            <Route path="/stock/availability" element={<AvailabilityPage />} />
            <Route path="/purchasing/invoices" element={<FAListPage />} />
            <Route path="/purchasing/invoices/new" element={<FAFormPage />} />
            <Route path="/purchasing/invoices/:id" element={<FADetailPage />} />
            <Route path="/purchasing/payments" element={<SupplierPaymentsPage />} />
            <Route path="/purchasing/requests" element={<PurchaseRequestsPage />} />
            <Route path="/purchasing/rfq" element={<RFQListPage />} />
            <Route path="/purchasing/rfq/new" element={<RFQFormPage />} />
            <Route path="/purchasing/rfq/:id" element={<RFQDetailPage />} />
            <Route path="/purchasing/mrp" element={<MRPPage />} />
            <Route path="/purchasing/orders" element={<BCListPage />} />
            <Route path="/purchasing/orders/new" element={<BCFormPage />} />
            <Route path="/purchasing/orders/:id" element={<BCDetailPage />} />
            <Route path="/sales/receivables" element={<ReceivablesPage />} />
            <Route path="/sales/orders" element={<CommandesListPage />} />
            <Route path="/sales/orders/:id" element={<CommandeDetailPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/approvals" element={<ApprovalsPage />} />
            <Route path="/monitor" element={<MonitorPage />} />
            <Route path="/finance/vat" element={<VatPage />} />
            <Route path="/finance/closing" element={<ClosingPage />} />
            <Route path="/my-space" element={<MySpacePage />} />
            <Route path="/admin/operation-types" element={<OperationTypesPage />} />
            <Route path="/admin/settings" element={<SettingsPage />} />
            <Route path="/admin/users" element={<UsersPage />} />
            <Route path="/finance/treasury" element={<TreasuryPage />} />
            <Route path="/finance/payroll" element={<PayrollPage />} />
            <Route path="/sales/credit-notes" element={<AvoirsPage />} />
            <Route path="/sales/collections" element={<EncaissementsPage />} />
            <Route path="/sales/payment-plans" element={<EcheanciersPage />} />
            <Route path="/sales/withholdings" element={<RetenuesPage />} />
            <Route path="/sales/write-offs" element={<AbandonsPage />} />
            <Route path="/sales/refunds" element={<RemboursementsPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/finance/expenses" element={<ExpensesPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/finance/accounts" element={<AccountsPage />} />
            {allItems().filter((i) => !BUILT.has(i.path)).map((i) => <Route key={i.id} path={i.path} element={<ComingSoon />} />)}
            <Route path="*" element={<ComingSoon />} />
          </Route>
          </Route>
        </Routes>
      </BrowserRouter>
      </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
