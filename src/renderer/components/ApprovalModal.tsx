import React from 'react';
import { ApprovalCard, type ApprovalCardProps } from './ApprovalCard';

export function ApprovalModal(props: Omit<ApprovalCardProps, 'placement'>) {
  return <ApprovalCard {...props} placement="floating" />;
}
