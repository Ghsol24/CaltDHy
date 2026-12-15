import { useAuthStore } from '../../stores/useAuthStore';
import { useJarStore } from '../../stores/useJarStore';
import { useTransactionStore } from '../../stores/useTransactionStore';
import { getCategoryIcon } from '../../utils/categories';
import { getLocalMonthString } from '../../utils/formatters';
import { HOUSING_CATEGORY, POCKETS } from '../../utils/welcomePlan';

const OWN_CATEGORIES = new Set([HOUSING_CATEGORY, ...POCKETS.map((pocket) => pocket.category)]);
const FUND_LOOK = { category: 'Mục tiêu chung', icon: '🫙', color: '#0D9467' };

/** Xem xong hoặc bỏ qua: lần đăng nhập sau không tự hiện nữa. Lỗi mạng thì thôi, lần sau hỏi lại. */
export function markWelcomeSeen() {
  const { user, updatePreferences } = useAuthStore.getState();
  if (user?.preferences?.welcomePending === true) updatePreferences({ welcomePending: false }).catch(() => {});
}

/**
 * Lưu hạn mức tháng này (một lần gọi) rồi tới hũ dự phòng. Gọi lại nhiều lần vẫn an toàn: hạn mức được ghi
 * đè, còn hũ đã tạo thì sửa chứ không tạo thêm.
 * @param {{ limits: Record<string, number>, fund: { target: number, targetDate: string | null } | null, fundName: string, fundId: string | null, retrying: boolean }} plan
 * @returns {Promise<string | null>} id của hũ
 */
export async function saveWelcomePlan({ limits, fund, fundName, fundId, retrying }) {
  const month = getLocalMonthString();
  const { budgets, budgetMonth, expenseCategories, updateBudgetsAndCategories } = useTransactionStore.getState();
  // Server xóa mọi danh mục không có trong gói gửi lên, nên giữ lại hạn mức ngoài các ngăn của Jerry.
  const others = budgetMonth === month
    ? Object.entries(budgets || {}).filter(([name, limit]) => !OWN_CATEGORIES.has(name) && Number(limit) > 0) : [];
  // Người dùng cũ có thể đã xóa bớt danh mục mặc định: thêm lại danh mục vừa được đặt hạn mức.
  const missing = Object.keys(limits).filter((name) => !expenseCategories.some((category) => category.name === name));
  const categories = missing.length
    ? [...expenseCategories, ...missing.map((name) => ({ name, icon: getCategoryIcon(name) }))] : null;
  await updateBudgetsAndCategories({ ...Object.fromEntries(others), ...limits }, categories, month);

  let id = fundId;
  if (!id && fund && retrying) {
    // Lần trước lỗi giữa chừng: hũ có thể đã được tạo mà máy không nhận được câu trả lời.
    const refreshed = await useJarStore.getState().fetchData();
    if (refreshed?.success === false) throw new Error(refreshed.error);
    id = useJarStore.getState().jars.find((jar) => jar.name === fundName && !jar.current)?.id || null;
  }
  // Người dùng cũ đã tự lập hũ cùng tên: để yên hũ đó, không tạo hũ trùng.
  if (!id && useJarStore.getState().jars.some((jar) => jar.name === fundName)) return null;
  const { createJar, updateJar, deleteJar } = useJarStore.getState();
  if (fund && id) await updateJar(id, fund);
  else if (fund) id = (await createJar({ ...FUND_LOOK, name: fundName, ...fund })).data.id;
  else if (id) {
    await deleteJar(id);
    id = null;
  }
  return id;
}
