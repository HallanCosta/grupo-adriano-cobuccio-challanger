import { Button } from "@/components/atoms/button";

type TransferBlockedViewProps = {
  onDeposit: () => void;
  onClose: () => void;
};

export const TransferBlockedView = ({
  onDeposit,
  onClose,
}: TransferBlockedViewProps) => (
  <div className="mt-1 space-y-4">
    <p role="status" className="text-sm text-navy-muted">
      Seu saldo está negativo. Faça um depósito para deixá-lo positivo antes
      de transferir.
    </p>
    <div className="flex gap-3 pt-1">
      <Button variant="ghost" onClick={onClose}>
        Fechar
      </Button>
      <Button onClick={onDeposit}>Depositar</Button>
    </div>
  </div>
);
