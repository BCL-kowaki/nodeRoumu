import { redirect } from "next/navigation";

// 業務管理の入口はスケジュール（ブックマークや設定メニューの「業務管理」からも来る）
export default function WorkIndexPage() {
  redirect("/admin/work/schedule");
}
