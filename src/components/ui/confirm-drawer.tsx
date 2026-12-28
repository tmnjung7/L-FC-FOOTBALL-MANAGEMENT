"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";

type Props = {
  trigger: ReactNode;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
};

/**
 * "정말 할까요?" 바텀시트. 브라우저 confirm() 대신 사용한다.
 * 경기 중 실수로 누르기 쉬운 버튼(다음 쿼터·경기 종료·쿼터 삭제)에 한 번 더 묻는 단계를 둔다.
 */
export function ConfirmDrawer({ trigger, title, description, confirmLabel, destructive = false, pending = false, onConfirm }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{title}</DrawerTitle>
          {description && <DrawerDescription className="whitespace-pre-line">{description}</DrawerDescription>}
        </DrawerHeader>
        <DrawerFooter>
          <Button
            size="lg"
            variant={destructive ? "destructive" : "default"}
            disabled={pending}
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
          <DrawerClose asChild>
            <Button size="lg" variant="outline">아니요, 돌아가기</Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
